/**
 * SensorChannel.ts
 *
 * One sensor as the student sees it: its connection, a steady reading, a Zero
 * button and a Reverse direction setting.
 *
 * ── Reading ───────────────────────────────────────────────────────────────────
 * The sensor streams on its own clock. Each sample goes into a short rolling
 * window, and the reading is
 *
 *   value = sign × (mean of window − zero offset)
 *
 * so zeroing and then reversing leaves zero where the student put it.
 *
 * Being connected does not mean data is arriving: `hasFreshReadingProperty` is
 * true only from the first sample until the samples stop, and nothing is shown,
 * zeroed or recorded without it.
 *
 * ── Zero ──────────────────────────────────────────────────────────────────────
 * `zeroedProperty` says whether the reading is relative to a zero the student
 * set and that still holds. A new connection, lost packets on an accumulating
 * sensor, and Reset All each clear it. A sensor with an absolute scale keeps its
 * zero when the same device reconnects (`zeroSurvivesReconnect`).
 *
 * ── Errors never reach the caller ─────────────────────────────────────────────
 * `connect()` resolves even when it fails (pattern from CartCollisions
 * `SmartCartChannel`): the button listener stays synchronous, and every outcome
 * lands on `connectionStateProperty` / `errorMessageProperty` for the panel to
 * show. A cancelled picker returns to DISCONNECTED with no message.
 */

import { BooleanProperty, DerivedProperty, NumberProperty, Property, type TReadOnlyProperty } from "scenerystack/axon";
import { roundSymmetric } from "scenerystack/dot";
import {
  AVERAGING_TIME_MS,
  DEFAULT_SAMPLE_PERIOD_MS,
  MINIMUM_STALE_TIME_MS,
  STALE_SAMPLE_PERIODS,
} from "../../BiomechanicsArmConstants.js";
import BiomechanicsArmNamespace from "../../BiomechanicsArmNamespace.js";
import {
  DeviceSelectionCancelled,
  type TransportKindValue,
  WrongSensorError,
} from "../../common/hardware/PascoTransport.js";
import type { TSensorDevice } from "../../common/hardware/SensorDevice.js";

export const ConnectionState = {
  DISCONNECTED: "disconnected",
  CONNECTING: "connecting",
  CONNECTED: "connected",
} as const;

export type ConnectionStateValue = (typeof ConnectionState)[keyof typeof ConnectionState];

/** `errorMessageProperty` value meaning the link dropped on its own (the view localizes it). */
export const CONNECTION_LOST = "disconnected";

/** `errorMessageProperty` value meaning the lab's other sensor was chosen (the view localizes it). */
export const WRONG_SENSOR = "wrongSensor";

/** Builds a fresh device for one connection over the given wire. */
export type SensorDeviceFactory = (kind: TransportKindValue) => TSensorDevice;

export type SensorChannelOptions = {
  readonly periodMs?: number;
  readonly averagingSamples?: number;
  /** Keep the zero when the same physical sensor reconnects. */
  readonly zeroSurvivesReconnect?: boolean;
};

export class SensorChannel {
  public readonly connectionStateProperty = new Property<ConnectionStateValue>(ConnectionState.DISCONNECTED);
  public readonly deviceNameProperty = new Property<string | null>(null);
  public readonly errorMessageProperty = new Property<string | null>(null);

  /** Which wire the current (or last) connection uses. */
  public readonly transportKindProperty = new Property<TransportKindValue | null>(null);

  /** The student's Reverse direction setting. */
  public readonly reversedProperty = new BooleanProperty(false);

  /** The reading: averaged, relative to the last zero, after Reverse direction. SI units. */
  public readonly valueProperty = new NumberProperty(0);

  /** True while connected and samples are arriving. */
  public readonly hasFreshReadingProperty: TReadOnlyProperty<boolean>;

  /** True once the student has zeroed this sensor and as long as that zero holds. */
  public readonly zeroedProperty = new BooleanProperty(false);

  /** Packet counts and raw bytes, refreshed about once a second, for `?showDiagnostics`. */
  public readonly diagnosticProperty = new Property<string>("");

  private readonly createDevice: SensorDeviceFactory;
  private readonly periodMs: number;
  private readonly averagingSamples: number;
  private device: TSensorDevice | null = null;
  private readonly window: number[] = [];
  private zeroOffset = 0;
  private samplesSinceDiagnostic = 0;

  private readonly zeroSurvivesReconnect: boolean;
  /** The physical sensor `zeroOffset` was measured on, or null when unknown. */
  private zeroedDeviceId: string | null = null;
  /** The physical sensor now connected, or null when unknown. */
  private deviceId: string | null = null;

  private readonly receivingProperty = new BooleanProperty(false);
  private readonly staleTimeMs: number;
  private timeSinceSampleMs = 0;

  public constructor(createDevice: SensorDeviceFactory, options?: SensorChannelOptions) {
    this.createDevice = createDevice;
    this.periodMs = options?.periodMs ?? DEFAULT_SAMPLE_PERIOD_MS;
    this.averagingSamples = options?.averagingSamples ?? Math.max(1, roundSymmetric(AVERAGING_TIME_MS / this.periodMs));
    this.zeroSurvivesReconnect = options?.zeroSurvivesReconnect ?? false;
    this.staleTimeMs = Math.max(MINIMUM_STALE_TIME_MS, STALE_SAMPLE_PERIODS * this.periodMs);
    this.hasFreshReadingProperty = new DerivedProperty(
      [this.connectionStateProperty, this.receivingProperty],
      (state, receiving) => state === ConnectionState.CONNECTED && receiving,
    );
    // Lazy so that toggling Reverse direction updates a held reading at once.
    this.reversedProperty.lazyLink(() => this.publish());
  }

  public get isConnected(): boolean {
    return this.connectionStateProperty.value === ConnectionState.CONNECTED;
  }

  public async connect(kind: TransportKindValue): Promise<void> {
    if (this.connectionStateProperty.value !== ConnectionState.DISCONNECTED) {
      return;
    }
    this.errorMessageProperty.value = null;
    this.connectionStateProperty.value = ConnectionState.CONNECTING;
    this.transportKindProperty.value = kind;
    // Each attempt gets a fresh device, so `this.device !== device` means Disconnect,
    // dispose or a newer attempt replaced this one while it was awaiting.
    let device: TSensorDevice | null = null;
    const isStale = () => this.device !== device;
    try {
      device = this.createDevice(kind);
      const thisDevice = device;
      thisDevice.onUnexpectedDisconnect(() => {
        if (this.device === thisDevice) {
          this.device = null;
          this.showDisconnected(CONNECTION_LOST);
        }
      });
      thisDevice.onReferenceLost(() => {
        if (this.device === thisDevice) {
          this.zeroedProperty.value = false;
          // Readings from before the loss are offset from those after it.
          this.window.length = 0;
        }
      });
      this.device = thisDevice;
      await thisDevice.connect();
      if (isStale()) {
        await thisDevice.disconnect().catch(() => undefined);
        return;
      }
      this.deviceNameProperty.value = thisDevice.name;
      this.beginStream(`${kind}:`, thisDevice.deviceId);
      await thisDevice.start(this.periodMs, (value) => {
        if (this.device === thisDevice) {
          this.accept(value);
        }
      });
      if (isStale()) {
        await thisDevice.disconnect().catch(() => undefined);
        return;
      }
      this.connectionStateProperty.value = ConnectionState.CONNECTED;
    } catch (error) {
      if (device && isStale()) {
        // Superseded: release this attempt's own device and leave the state alone.
        await device.disconnect().catch(() => undefined);
        return;
      }
      // State first: once it is set, a newer attempt may start while this device is still closing.
      this.device = null;
      this.showDisconnected(SensorChannel.messageFor(error));
      await device?.disconnect().catch(() => undefined);
    }
  }

  private static messageFor(error: unknown): string | null {
    if (error instanceof DeviceSelectionCancelled) {
      return null;
    }
    if (error instanceof WrongSensorError) {
      return WRONG_SENSOR;
    }
    return error instanceof Error ? error.message : String(error);
  }

  /** The state goes last, so that its listeners see the message that explains it. */
  private showDisconnected(message: string | null): void {
    this.receivingProperty.value = false;
    this.deviceNameProperty.value = null;
    this.errorMessageProperty.value = message;
    this.connectionStateProperty.value = ConnectionState.DISCONNECTED;
  }

  /** Forgets the previous connection's readings and, unless it still holds, its zero. */
  private beginStream(wire: string, id: string | null): void {
    this.deviceId = id === null ? null : `${wire}${id}`;
    const zeroHolds =
      this.zeroSurvivesReconnect &&
      this.zeroedProperty.value &&
      this.deviceId !== null &&
      this.deviceId === this.zeroedDeviceId;
    if (!zeroHolds) {
      this.zeroOffset = 0;
      this.zeroedProperty.value = false;
    }
    this.discardReadings();
  }

  /** Empties the averaging window; there is no reading until the next sample. */
  public discardReadings(): void {
    this.window.length = 0;
    this.timeSinceSampleMs = 0;
    this.receivingProperty.value = false;
    this.publish();
  }

  /** Notices a stream that has stopped although the link is up. */
  public step(dt: number): void {
    if (this.receivingProperty.value) {
      this.timeSinceSampleMs += dt * 1000;
      if (this.timeSinceSampleMs >= this.staleTimeMs) {
        this.discardReadings();
      }
    }
  }

  public async disconnect(): Promise<void> {
    const device = this.device;
    this.device = null;
    // Before awaiting: by the time a slow device answers, a newer connection may exist.
    this.showDisconnected(null);
    await device?.disconnect();
  }

  /** One raw sample from the device. Public so tests can feed readings directly. */
  public accept(rawValue: number): void {
    this.window.push(rawValue);
    if (this.window.length > this.averagingSamples) {
      this.window.shift();
    }
    this.publish();
    this.timeSinceSampleMs = 0;
    this.receivingProperty.value = true;

    this.samplesSinceDiagnostic++;
    if (this.samplesSinceDiagnostic * this.periodMs >= 1000) {
      this.samplesSinceDiagnostic = 0;
      this.diagnosticProperty.value = this.device?.diagnostic ?? "";
    }
  }

  /** Makes the current reading the new zero. Returns false, changing nothing, when there is no reading. */
  public zero(): boolean {
    if (!this.hasFreshReadingProperty.value || this.window.length === 0) {
      return false;
    }
    this.zeroOffset = this.rawMean();
    this.zeroedDeviceId = this.deviceId;
    this.publish();
    this.zeroedProperty.value = true;
    return true;
  }

  private rawMean(): number {
    let sum = 0;
    for (const value of this.window) {
      sum += value;
    }
    return sum / this.window.length;
  }

  /** With no reading the value is 0, not the last sensor's reading. */
  private publish(): void {
    if (this.window.length === 0) {
      this.valueProperty.value = 0;
      return;
    }
    const sign = this.reversedProperty.value ? -1 : 1;
    // `+ 0` so a reversed zero reads 0, not −0.
    this.valueProperty.value = sign * (this.rawMean() - this.zeroOffset) + 0;
  }

  /** Reset All: clears the zero, Reverse direction and any old error; the connection is kept. */
  public reset(): void {
    this.zeroOffset = 0;
    this.zeroedProperty.value = false;
    this.errorMessageProperty.value = null;
    this.reversedProperty.reset();
    this.publish();
  }

  public dispose(): void {
    this.device?.disconnect().catch(() => undefined);
    this.device = null;
    this.hasFreshReadingProperty.dispose();
    this.receivingProperty.dispose();
    this.zeroedProperty.dispose();
    this.connectionStateProperty.dispose();
    this.deviceNameProperty.dispose();
    this.errorMessageProperty.dispose();
    this.transportKindProperty.dispose();
    this.reversedProperty.dispose();
    this.valueProperty.dispose();
    this.diagnosticProperty.dispose();
  }
}

BiomechanicsArmNamespace.register("SensorChannel", SensorChannel);
