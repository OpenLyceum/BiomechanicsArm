# Biomechanics Arm — Model

See the [implementation notes](implementation-notes.md) for sensor setup and the checks
still needed on physical equipment.

## Overview

The **Lab** screen is the measuring instrument for a static-equilibrium lab. A rod
(the "forearm") pivots on a rotary motion sensor (the "elbow"). A brass cylinder
sits near the rod's far end, and a horizontal string from the rod's centre hole
to a force sensor (the "biceps") holds the rod at an angle. Students hold the arm
at about ten angles, record the string tension and the angle at each, and then
compare the torque of the string with the torque of the weights in a spreadsheet.

The live readouts show two quantities.

| Quantity | Sensor | Unit shown |
|---|---|---|
| String tension | Wireless Force Acceleration Sensor (PS-3202) | newtons, to 0.01 N |
| Arm angle | Wireless Rotary Motion Sensor (PS-3220) | degrees, to 0.1° |

It does not compute torque, percent error, the force at the pivot, or the angle
α above the horizontal that the handout asks students to work out from the
sensor angle.

## Readings

The default period is 50 ms (20 samples/s) per channel. Each readout averages
the samples of the last half second. Allow that long for a change in load or
angle to fill the window. A dash replaces the reading while no data arrives. The two channels update independently.

- Force uses a straight-line conversion through raw codes 32768 (0 N) and
  5000 (50 N). This is the assumed factory scale.
- Angle accumulates encoder changes from the start of streaming at 2000 counts
  per turn (0.18° per count). Display precision does not imply sensor accuracy.

## Zero and Reverse direction

- **Zero** makes the present reading the new zero for that sensor. The handout's
  procedure is to unhook the string, let the rod hang straight down and still,
  and zero both sensors: the force then reads only the string tension, and the
  angle is measured from the hanging position.
- **Reverse direction** flips the sign of a reading without moving its zero. Use
  it if lifting the rod makes the angle go negative, or if pulling the string
  reads as a negative force. Which way is positive depends on which way round
  each sensor is mounted.

With the angle zeroed at hanging, horizontal is 90° and straight up is 180°, so
the arm's angle above the horizontal is the sensor angle minus 90°. The arm
diagram draws the zero direction as straight down.

The panel shows *Zero needed* until its sensor is zeroed. The angle must be
zeroed again after each reconnection, and after lost data, because the encoder
only measures changes. The force zero is kept if the same sensor reconnects.

## Recording, graph and export

With both sensors sending readings and the angle zeroed, *Record point* adds the present angle and tension to the table (up to 15 points).
The graph plots tension against angle. *Swap axes* plots angle against tension.
Both axes always include zero. A ring on the graph marks the live reading.
*Download CSV* saves the table, with one more decimal place than is displayed,
for analysis in a spreadsheet. On a system that writes decimals with a comma,
turn on *CSV with decimal commas and semicolons* (Preferences → Simulation, or
`?decimalCommaCsv`) so that Excel opens the file in separate columns.

## Demo mode

Enable demo mode and choose Demo for each channel. The slider sets the arm's
angle from hanging, initially 0° and adjustable to 175°. The demo encoder
uses the same count size as the real channel and measures from the angle at
which the stream started.

Write $\alpha$ for the physical angle above horizontal. The horizontal string
acts at the rod's centre, $L_T=0.165$ m from the pivot. The cylinder sits at
$L_C=0.300$ m. With $m_{rod}=0.0292$ kg, $m_C=0.0753$ kg and $g=9.8$ m/s²,
torque balance for a taut string gives

$$
T L_T \sin\alpha = (m_C L_C + m_{rod} L_T)g\cos\alpha.
$$

The demo sets tension to zero at and below horizontal. Just above horizontal
the moment arm approaches zero, so the demo caps the calculated tension at
50 N. It then adds a 0.12 N offset and Gaussian noise with standard deviation
0.01 N per sample, before averaging and zero correction.

## Simplifications and assumptions

Zeroing assumes an unloaded force sensor and a still, hanging rod. A misaligned
string changes the component measured along the sensor axis. The demo neglects
pivot friction, thumbscrew mass and departures from a horizontal pull. The two
averages describe a static pose only if the arm stays still. The physical
sensor conversions still need confirmation with these devices.

## References

- PHY 127, *Biomechanics*, supplies the apparatus and sample dimensions.
  [Lab model tests](../tests/LabModel.test.ts) compare the ideal calculation
  with seven angle and tension pairs transcribed from sample measurements
  (105° to 158°). The source gives no measurement uncertainties. The 25%
  relative tolerance is a regression check.
- [PASCO datasheet transcription](../src/common/hardware/PascoProtocol.ts)
  records the assumed conversions from [pascoTS](https://github.com/OpenPhysics/pascoTS).
