import { afterEach, describe, expect, it, vi } from "vitest";
import { DeviceSelectionCancelled } from "../src/common/hardware/PascoTransport.js";
import { UsbPascoTransport } from "../src/common/hardware/UsbPascoTransport.js";

type Transfer = { status: string; data?: DataView };

const endpoint = (direction: string, endpointNumber: number) => ({ direction, endpointNumber, packetSize: 64 });

/** A USB sensor whose IN transfers the test supplies one at a time. */
function mockDevice(serialNumber: string | undefined = "123") {
  const pending: PromiseWithResolvers<Transfer>[] = [];
  const device = {
    opened: false,
    productName: "Force Accel",
    productId: 42,
    serialNumber,
    configuration: {
      interfaces: [{ interfaceNumber: 0, alternate: { endpoints: [endpoint("out", 3), endpoint("in", 2)] } }],
    },
    open: vi.fn(() => {
      device.opened = true;
      return Promise.resolve();
    }),
    close: vi.fn(() => {
      device.opened = false;
      pending.at(-1)?.reject(new Error("closed"));
      return Promise.resolve();
    }),
    claimInterface: vi.fn(async () => undefined),
    clearHalt: vi.fn(async () => undefined),
    controlTransferIn: vi.fn(async () => ({ status: "ok" })),
    controlTransferOut: vi.fn(async () => ({ status: "ok" })),
    transferOut: vi.fn(async (_endpoint: number, _data: ArrayBuffer) => ({ status: "ok" })),
    transferIn: vi.fn((_endpoint: number, _length: number) => {
      const transfer = Promise.withResolvers<Transfer>();
      pending.push(transfer);
      return transfer.promise;
    }),
  };
  const receive = async (transfer: Transfer) => {
    const reads = pending.length;
    pending.at(-1)?.resolve(transfer);
    // Until the loop asks for the next transfer, or gives up.
    await vi.waitFor(() => expect(pending.length > reads || !device.opened).toBe(true));
  };
  return { device, receive };
}

function stubUsb(requestDevice: () => Promise<unknown>) {
  const usb = { requestDevice: vi.fn(requestDevice), addEventListener: vi.fn(), removeEventListener: vi.fn() };
  vi.stubGlobal("navigator", { usb });
  return usb;
}

const bytes = (...values: number[]): Transfer => ({ status: "ok", data: new DataView(Uint8Array.from(values).buffer) });

describe("UsbPascoTransport", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("enables the bridge and hands packets on with their service", async () => {
    const { device, receive } = mockDevice();
    stubUsb(async () => device);
    const transport = new UsbPascoTransport();
    const packets: [number, number[]][] = [];
    transport.packetListener = (serviceId, data) => packets.push([serviceId, [...data]]);
    await transport.connect("Force Accel", 4);
    expect(device.controlTransferOut).toHaveBeenCalledWith(expect.objectContaining({ request: 0xfb, index: 0x3500 }));
    expect(device.transferIn).toHaveBeenCalledWith(2, 64);
    await receive(bytes(1, 4, 0x07, 0x00, 0x80));
    expect(packets).toEqual([[1, [0x07, 0x00, 0x80]]]);
    await transport.disconnect();
    expect(device.opened).toBe(false);
  });

  it("frames writes with the service and characteristic on the OUT endpoint", async () => {
    const { device } = mockDevice();
    stubUsb(async () => device);
    const transport = new UsbPascoTransport();
    await transport.connect("Force Accel", 4);
    await transport.write(0, 2, [0x07]);
    const [endpointNumber, frame] = device.transferOut.mock.calls[0]!;
    expect(endpointNumber).toBe(3);
    expect([...new Uint8Array(frame)]).toEqual([0, 2, 0x07]);
    await transport.disconnect();
    await expect(transport.write(0, 2, [0x07])).rejects.toThrow("not connected");
  });

  it("identifies a sensor by its serial number, and not at all without one", async () => {
    const ids: (string | null)[] = [];
    for (const { device } of [mockDevice("A1"), mockDevice("")]) {
      stubUsb(async () => device);
      const transport = new UsbPascoTransport();
      await transport.connect("Force Accel", 4);
      ids.push(transport.deviceId);
      await transport.disconnect();
    }
    expect(ids).toEqual(["42:A1", null]);
  });

  it("reports a dismissed picker as a cancellation", async () => {
    stubUsb(() => Promise.reject(Object.assign(new Error("none"), { name: "NotFoundError" })));
    await expect(new UsbPascoTransport().connect("Force Accel", 4)).rejects.toThrow(DeviceSelectionCancelled);
  });

  it("reports the link lost after repeated failed reads, once", async () => {
    const { device, receive } = mockDevice();
    const usb = stubUsb(async () => device);
    const transport = new UsbPascoTransport();
    const lost = vi.fn();
    transport.disconnectListener = lost;
    await transport.connect("Force Accel", 4);
    await receive({ status: "babble" });
    await receive({ status: "babble" });
    expect(lost).not.toHaveBeenCalled();
    await receive({ status: "babble" });
    expect(lost).toHaveBeenCalledTimes(1);
    expect(usb.removeEventListener).toHaveBeenCalled();
    expect(transport.isConnected).toBe(false);
  });
});
