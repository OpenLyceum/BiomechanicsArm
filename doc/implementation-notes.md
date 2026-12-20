# Biomechanics Arm — Implementation Notes

The [model](model.md) describes the measurements and demo torque calculation.

## Architecture

`LabModel` owns two `SensorChannel` instances, the recorded points, the axis
swap and the demo angle. Each channel receives samples through `TSensorDevice`.
`PascoSensorDevice` pairs a sensor specification with a Bluetooth or USB
transport. Both `DemoSensorDevice` instances read one `DemoArm`. `?demo` or
the demo preference exposes additional connection buttons and the slider.

`LabScreenView` puts the sensor controls beside the arm diagram and table.
`PointsGraphNode` rescales from recorded points, keeping zero and at least
the initial 0–180° and 0–5 N extents. The live ring is clipped so moving
the arm cannot move the axes.

## Key design decisions

- Sensor callbacks drive readings independently of animation. Apply
  `sign × (window mean − zero offset)` in native units. Reversing direction
  therefore preserves the zero. Convert radians to degrees once at
  `angleDegreesProperty`. The table and CSV use the stored point, so later
  calibration changes leave existing rows alone.
- Record tests both connection states and the 15-point limit. It does not
  wait for the first packet or a full averaging window. Reset All clears
  points, offsets, reversals, axis swap and demo angle but keeps connections.
- Reach each browser picker synchronously from the click. Each connection
  attempt owns a fresh device. `SensorChannel` checks identity after connect
  and start and ignores stale callbacks. Register Bluetooth cleanup before
  awaiting notifications so a failed or superseded start cannot leak a listener.

## Sensor configuration

[Protocol definitions](../src/common/hardware/PascoProtocol.ts) give the
packet layout. `samplePeriod` sets both devices' period in ms (5–1000,
default 50). The averaging window stays at ten samples.

| Sensor | Interface | Channel → sensor | Sample | Conversion |
|---|---|---|---|---|
| PS-3202 | 1028 | 0 → 2023 | unsigned 16-bit | line through (32768, 0 N) and (5000, 50 N) |
| PS-3220 | 1041 | 0 → 2047 | signed 16-bit count change | running sum × 2π / 2000 rad |

The rotary device receives `37 01 00` before sampling. Its decoder starts
a fresh count sum on each stream. Start all three PS-3202 channels and
acknowledge every eighth packet independently on each service, even though
only channel zero supplies data to the force panel.

The USB adapter follows the [Motion Sensor bridge](https://github.com/OpenLyceum/MotionSensor/blob/main/doc/implementation-notes.md).
It assumes bulk endpoints and a vendor enable request (`0xfb`, index
`0x3500`). Neither transport is confirmed on the PS-3202 or PS-3220.
Do not infer compatibility from detection of a PASCO device alone.

## Accessibility

Alt+P records and Alt+0 zeroes both channels. The fixed table reuses its
delete buttons so the traversal order stays stable. Recording and deletion
announce the affected row.

## Testing

`tests/PascoProtocol.test.ts` and `tests/SensorDevice.test.ts` check
calibration, count accumulation, setup and per-service acknowledgements.
`tests/SensorChannel.test.ts` exercises averaging, reversal and stale
connections. `tests/BluetoothPascoTransport.test.ts` covers notification
cleanup. `tests/LabModel.test.ts` checks point snapshots, CSV, reset and
the demo against the handout.

On hardware, look for *Force Accel* and *Rotary Motion* in the Bluetooth
picker. Enable `?showDiagnostics` for packet counts, the last data bytes
and USB logs. With the unloaded sensor zeroed, a 100 g mass should give
about 0.98 N in magnitude. Check 360° per turn and leave both streams
running long enough to cross several acknowledgement cycles.

For USB, open [the probe](../scripts/probe/usb-probe.html) on the development
server with one device attached. Use WebUSB to inspect endpoints, wake the
bridge and start sampling. Look for channel data beginning `01 04`. If the
picker is empty, the WebHID option can inspect reports for a different
interface. The sim has no HID transport.
