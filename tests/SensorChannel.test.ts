import { describe, expect, it, vi } from "vitest";
import { TransportKind, WrongSensorError } from "../src/common/hardware/PascoTransport.js";
import { CONNECTION_LOST, ConnectionState, SensorChannel, WRONG_SENSOR } from "../src/lab/model/SensorChannel.js";
import { FakeSensorDevice } from "./helpers/FakeSensorDevice.js";

/** A fake device whose connect() and start() wait until the test settles them. */
class DeferredSensorDevice extends FakeSensorDevice {
  public readonly connecting = Promise.withResolvers<void>();
  public readonly starting = Promise.withResolvers<void>();
  public readonly disconnectSpy = vi.fn();

  public override async connect(): Promise<void> {
    await this.connecting.promise;
    await super.connect();
  }

  public override async start(periodMs: number, onSample: (value: number) => void): Promise<void> {
    await super.start(periodMs, onSample);
    await this.starting.promise;
  }

  public override disconnect(): Promise<void> {
    this.disconnectSpy();
    return super.disconnect();
  }
}

const setup = (averagingSamples = 1) => {
  const device = new FakeSensorDevice();
  const channel = new SensorChannel(() => device, { periodMs: 50, averagingSamples });
  return { device, channel };
};

describe("SensorChannel", () => {
  it("connects, names the device and streams at the requested period", async () => {
    const { device, channel } = setup();
    await channel.connect(TransportKind.BLUETOOTH);
    expect(channel.connectionStateProperty.value).toBe(ConnectionState.CONNECTED);
    expect(channel.deviceNameProperty.value).toBe("Fake 000-001");
    expect(channel.transportKindProperty.value).toBe(TransportKind.BLUETOOTH);
    expect(device.periodMs).toBe(50);
    device.emit(1.25);
    expect(channel.valueProperty.value).toBe(1.25);
  });

  it("averages over the window", async () => {
    const { device, channel } = setup(4);
    await channel.connect(TransportKind.USB);
    for (const value of [1, 2, 3, 4]) {
      device.emit(value);
    }
    expect(channel.valueProperty.value).toBeCloseTo(2.5, 12);
    device.emit(5); // window is now 2, 3, 4, 5
    expect(channel.valueProperty.value).toBeCloseTo(3.5, 12);
  });

  it("zeroes at the current reading", async () => {
    const { device, channel } = setup();
    await channel.connect(TransportKind.BLUETOOTH);
    device.emit(0.3);
    channel.zero();
    expect(channel.valueProperty.value).toBe(0);
    device.emit(2.3);
    expect(channel.valueProperty.value).toBeCloseTo(2, 12);
  });

  it("reverses about the zero, and at once", async () => {
    const { device, channel } = setup();
    await channel.connect(TransportKind.BLUETOOTH);
    device.emit(0.3);
    channel.zero();
    device.emit(2.3);
    channel.reversedProperty.value = true;
    expect(channel.valueProperty.value).toBeCloseTo(-2, 12);
    device.emit(0.3);
    expect(Object.is(channel.valueProperty.value, 0)).toBe(true);
  });

  it("returns silently from a cancelled picker", async () => {
    const { device, channel } = setup();
    device.cancel = true;
    await channel.connect(TransportKind.BLUETOOTH);
    expect(channel.connectionStateProperty.value).toBe(ConnectionState.DISCONNECTED);
    expect(channel.errorMessageProperty.value).toBeNull();
  });

  it("reports a failed connection without rejecting", async () => {
    const { device, channel } = setup();
    device.failWith = "GATT Server is disconnected";
    await channel.connect(TransportKind.BLUETOOTH);
    expect(channel.connectionStateProperty.value).toBe(ConnectionState.DISCONNECTED);
    expect(channel.errorMessageProperty.value).toBe("GATT Server is disconnected");
  });

  it("reports a dropped link and ignores late samples", async () => {
    const { device, channel } = setup();
    await channel.connect(TransportKind.BLUETOOTH);
    device.emit(1);
    device.drop();
    expect(channel.connectionStateProperty.value).toBe(ConnectionState.DISCONNECTED);
    expect(channel.errorMessageProperty.value).toBe(CONNECTION_LOST);
    device.emit(9);
    expect(channel.valueProperty.value).toBe(1);
  });

  it("reset clears zero and Reverse direction but keeps the connection", async () => {
    const { device, channel } = setup();
    await channel.connect(TransportKind.BLUETOOTH);
    device.emit(0.5);
    channel.zero();
    channel.reversedProperty.value = true;
    channel.reset();
    expect(channel.isConnected).toBe(true);
    expect(channel.reversedProperty.value).toBe(false);
    expect(channel.valueProperty.value).toBe(0.5);
  });

  it("disconnects", async () => {
    const { device, channel } = setup();
    await channel.connect(TransportKind.BLUETOOTH);
    await channel.disconnect();
    expect(device.connected).toBe(false);
    expect(channel.connectionStateProperty.value).toBe(ConnectionState.DISCONNECTED);
    expect(channel.deviceNameProperty.value).toBeNull();
  });

  it("clears the message of an old failure on reset", async () => {
    const { device, channel } = setup();
    await channel.connect(TransportKind.BLUETOOTH);
    device.drop();
    channel.reset();
    expect(channel.errorMessageProperty.value).toBeNull();
  });

  it("reports the wrong sensor as such", async () => {
    const { device, channel } = setup();
    device.connect = () => Promise.reject(new WrongSensorError("no"));
    await channel.connect(TransportKind.USB);
    expect(channel.errorMessageProperty.value).toBe(WRONG_SENSOR);
    expect(channel.connectionStateProperty.value).toBe(ConnectionState.DISCONNECTED);
  });

  it("sets the error before the state, so state listeners can read it", async () => {
    const { device, channel } = setup();
    await channel.connect(TransportKind.BLUETOOTH);
    const seen: (string | null)[] = [];
    channel.connectionStateProperty.lazyLink(() => seen.push(channel.errorMessageProperty.value));
    device.drop();
    expect(seen).toEqual([CONNECTION_LOST]);
  });

  describe("averaging window", () => {
    const readingAfterStep = async (periodMs: number, samples: number) => {
      const device = new FakeSensorDevice();
      const channel = new SensorChannel(() => device, { periodMs });
      await channel.connect(TransportKind.BLUETOOTH);
      for (let i = 0; i < 200; i++) {
        device.emit(0);
      }
      for (let i = 0; i < samples; i++) {
        device.emit(1);
      }
      return channel.valueProperty.value;
    };

    it("spans half a second whatever the sample period, and at least one sample", async () => {
      expect(await readingAfterStep(50, 9)).toBeCloseTo(0.9, 12);
      expect(await readingAfterStep(50, 10)).toBe(1);
      expect(await readingAfterStep(5, 99)).toBeCloseTo(0.99, 12);
      expect(await readingAfterStep(5, 100)).toBe(1);
      expect(await readingAfterStep(1000, 1)).toBe(1);
    });
  });

  describe("fresh readings", () => {
    it("start with the first sample, not with the connection", async () => {
      const { device, channel } = setup();
      await channel.connect(TransportKind.BLUETOOTH);
      expect(channel.hasFreshReadingProperty.value).toBe(false);
      device.emit(1);
      expect(channel.hasFreshReadingProperty.value).toBe(true);
    });

    it("end when the stream stops while the link stays up, and resume with it", async () => {
      const { device, channel } = setup();
      await channel.connect(TransportKind.BLUETOOTH);
      device.emit(1);
      channel.step(0.5);
      expect(channel.hasFreshReadingProperty.value).toBe(true);
      channel.step(0.5);
      expect(channel.hasFreshReadingProperty.value).toBe(false);
      expect(channel.isConnected).toBe(true);
      device.emit(2);
      expect(channel.hasFreshReadingProperty.value).toBe(true);
      expect(channel.valueProperty.value).toBe(2);
    });

    it("wait for several periods of a slow sampler", async () => {
      const device = new FakeSensorDevice();
      const channel = new SensorChannel(() => device, { periodMs: 1000 });
      await channel.connect(TransportKind.BLUETOOTH);
      device.emit(1);
      channel.step(4.9);
      expect(channel.hasFreshReadingProperty.value).toBe(true);
      channel.step(0.2);
      expect(channel.hasFreshReadingProperty.value).toBe(false);
    });

    it("do not carry over to the next connection", async () => {
      const { device, channel } = setup();
      await channel.connect(TransportKind.BLUETOOTH);
      device.emit(2.4);
      device.drop();
      expect(channel.hasFreshReadingProperty.value).toBe(false);
      await channel.connect(TransportKind.BLUETOOTH);
      expect(channel.hasFreshReadingProperty.value).toBe(false);
      expect(channel.valueProperty.value).toBe(0);
    });

    it("are needed to zero", async () => {
      const { device, channel } = setup();
      await channel.connect(TransportKind.BLUETOOTH);
      expect(channel.zero()).toBe(false);
      expect(channel.zeroedProperty.value).toBe(false);
      device.emit(0.12);
      expect(channel.valueProperty.value).toBe(0.12);
      expect(channel.zero()).toBe(true);
      expect(channel.zeroedProperty.value).toBe(true);
    });
  });

  describe("the zero after a reconnection", () => {
    const reconnect = async (zeroSurvivesReconnect: boolean, nextDeviceId: string | null = "fake-1") => {
      const device = new FakeSensorDevice();
      const channel = new SensorChannel(() => device, { averagingSamples: 1, zeroSurvivesReconnect });
      await channel.connect(TransportKind.BLUETOOTH);
      device.emit(0.12);
      channel.zero();
      device.drop();
      device.deviceId = nextDeviceId;
      await channel.connect(TransportKind.BLUETOOTH);
      device.emit(1.75);
      return channel;
    };

    it("is needed again when it cannot survive", async () => {
      const channel = await reconnect(false);
      expect(channel.zeroedProperty.value).toBe(false);
      expect(channel.valueProperty.value).toBe(1.75);
    });

    it("is kept for the same sensor when it can", async () => {
      const channel = await reconnect(true);
      expect(channel.zeroedProperty.value).toBe(true);
      expect(channel.valueProperty.value).toBeCloseTo(1.63, 12);
    });

    it("is not kept for another sensor, or one that cannot be identified", async () => {
      for (const id of ["fake-2", null]) {
        const channel = await reconnect(true, id);
        expect(channel.zeroedProperty.value).toBe(false);
        expect(channel.valueProperty.value).toBe(1.75);
      }
    });
  });

  it("needs a new zero, and a new average, after lost data", async () => {
    const { device, channel } = setup(4);
    await channel.connect(TransportKind.BLUETOOTH);
    device.emit(1);
    channel.zero();
    device.loseReference();
    device.emit(3);
    expect(channel.zeroedProperty.value).toBe(false);
    expect(channel.valueProperty.value).toBe(2);
  });

  it("does not let a slow disconnect overwrite a newer connection", async () => {
    const slow = Promise.withResolvers<void>();
    const devices = [new FakeSensorDevice(), new FakeSensorDevice()];
    devices[0]!.disconnect = () => slow.promise;
    let next = 0;
    const channel = new SensorChannel(() => devices[next++]!, { averagingSamples: 1 });
    await channel.connect(TransportKind.BLUETOOTH);
    const disconnecting = channel.disconnect();
    expect(channel.connectionStateProperty.value).toBe(ConnectionState.DISCONNECTED);
    await channel.connect(TransportKind.BLUETOOTH);
    slow.resolve();
    await disconnecting;
    expect(channel.connectionStateProperty.value).toBe(ConnectionState.CONNECTED);
    await channel.disconnect();
    expect(devices[1]!.connected).toBe(false);
  });

  describe("an attempt superseded while pending", () => {
    const deferredSetup = () => {
      const devices: DeferredSensorDevice[] = [];
      const channel = new SensorChannel(
        () => {
          const device = new DeferredSensorDevice();
          devices.push(device);
          return device;
        },
        { periodMs: 50, averagingSamples: 1 },
      );
      return { devices, channel };
    };

    it("disconnects its own device when Disconnect lands during connect()", async () => {
      const { devices, channel } = deferredSetup();
      const connecting = channel.connect(TransportKind.BLUETOOTH);
      await channel.disconnect();
      devices[0]!.connecting.resolve();
      await connecting;
      expect(devices[0]!.connected).toBe(false);
      expect(devices[0]!.disconnectSpy).toHaveBeenCalledTimes(2);
      expect(channel.connectionStateProperty.value).toBe(ConnectionState.DISCONNECTED);
      expect(channel.deviceNameProperty.value).toBeNull();
    });

    it("disconnects its own device when Disconnect lands during start()", async () => {
      const { devices, channel } = deferredSetup();
      const connecting = channel.connect(TransportKind.BLUETOOTH);
      devices[0]!.connecting.resolve();
      await vi.waitFor(() => expect(channel.deviceNameProperty.value).toBe("Fake 000-001"));
      await channel.disconnect();
      devices[0]!.starting.resolve();
      await connecting;
      expect(devices[0]!.connected).toBe(false);
      expect(channel.connectionStateProperty.value).toBe(ConnectionState.DISCONNECTED);
    });

    it("leaves a newer attempt alone when the old one finishes or fails late", async () => {
      const { devices, channel } = deferredSetup();
      const first = channel.connect(TransportKind.BLUETOOTH);
      await channel.disconnect();
      const second = channel.connect(TransportKind.USB);
      devices[1]!.connecting.resolve();
      devices[1]!.starting.resolve();
      await second;
      devices[0]!.connecting.reject(new Error("GATT Server is disconnected"));
      await first;
      expect(devices[0]!.disconnectSpy).toHaveBeenCalledTimes(2);
      expect(devices[1]!.disconnectSpy).not.toHaveBeenCalled();
      expect(channel.connectionStateProperty.value).toBe(ConnectionState.CONNECTED);
      expect(channel.errorMessageProperty.value).toBeNull();
      devices[1]!.emit(2);
      expect(channel.valueProperty.value).toBe(2);
    });

    it("disconnects its own device when disposed during connect()", async () => {
      const { devices, channel } = deferredSetup();
      const connecting = channel.connect(TransportKind.BLUETOOTH);
      channel.dispose();
      devices[0]!.connecting.resolve();
      await connecting;
      expect(devices[0]!.connected).toBe(false);
    });
  });
});
