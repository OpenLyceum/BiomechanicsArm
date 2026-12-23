import { SENSOR_PANEL_SETTINGS } from "../../BiomechanicsArmConstants.js";
/**
 * SensorPanel.ts
 *
 * One sensor: how to connect it (Bluetooth, USB, or the simulated sensor in demo
 * mode), its state, a large live reading, a Zero button and Reverse direction.
 */

import { DerivedProperty, type TReadOnlyProperty } from "scenerystack/axon";
import { toFixed } from "scenerystack/dot";
import { StringUtils } from "scenerystack/phetcommon";
import { HBox, Node, Rectangle, type TColor, Text, VBox } from "scenerystack/scenery";
import { PhetFont } from "scenerystack/scenery-phet";
import { Checkbox, RectangularPushButton } from "scenerystack/sun";
import BiomechanicsArmColors from "../../BiomechanicsArmColors.js";
import { FLAT_PANEL_PUSH_BUTTON_OPTIONS, LIGHT_SURFACE_TEXT_FILL } from "../../common/BiomechanicsArmButtonOptions.js";
import { BIOMECHANICS_ARM_CHECKBOX_OPTIONS } from "../../common/BiomechanicsArmControlOptions.js";
import { BiomechanicsArmPanel } from "../../common/BiomechanicsArmPanel.js";
import { TransportKind, type TransportKindValue } from "../../common/hardware/PascoTransport.js";
import { isTransportAvailable } from "../../common/hardware/transportSupport.js";
import { StringManager } from "../../i18n/StringManager.js";
import { CONNECTION_LOST, ConnectionState, type SensorChannel, WRONG_SENSOR } from "../model/SensorChannel.js";

const FONT = new PhetFont(SENSOR_PANEL_SETTINGS.FONT_SIZE);
const BUTTON_FONT = new PhetFont({ size: SENSOR_PANEL_SETTINGS.BUTTON_FONT_SIZE, weight: "bold" });
const READOUT_FONT = new PhetFont({ size: SENSOR_PANEL_SETTINGS.READOUT_FONT_SIZE, weight: "bold" });
const READOUT_HEIGHT: number = SENSOR_PANEL_SETTINGS.READOUT_HEIGHT;

export type SensorPanelOptions = {
  readonly title: TReadOnlyProperty<string>;
  readonly color: TColor;
  /** Pattern with a `{{value}}` placeholder, e.g. "{{value}} N". */
  readonly valuePattern: TReadOnlyProperty<string>;
  /** The reading in display units. */
  readonly displayValueProperty: TReadOnlyProperty<number>;
  readonly decimals: number;
  readonly demoModeProperty: TReadOnlyProperty<boolean>;
  readonly showDiagnostics: boolean;
  readonly width: number;
  /** Speaks a message to screen readers. */
  readonly announce: (message: string) => void;
  readonly accessibleNames: {
    readonly bluetooth: TReadOnlyProperty<string>;
    readonly usb: TReadOnlyProperty<string>;
    readonly demo: TReadOnlyProperty<string>;
    readonly disconnect: TReadOnlyProperty<string>;
    readonly zero: TReadOnlyProperty<string>;
    readonly reverse: TReadOnlyProperty<string>;
  };
};

export class SensorPanel extends BiomechanicsArmPanel {
  /** The status paragraph and the interactive nodes, in traversal order. */
  public readonly traversalNodes: readonly Node[];

  public constructor(channel: SensorChannel, options: SensorPanelOptions) {
    const labels = StringManager.getInstance().getLabelStrings();
    const a11y = StringManager.getInstance().getLabA11yStrings();
    const innerWidth = options.width - 24;

    // A connection button that has focus when the state changes may be about to hide. Linked
    // before the buttons' visibility is derived from the state, so that it runs first.
    const connectionButtons: Node[] = [];
    let focusedButton: Node | undefined;
    channel.connectionStateProperty.lazyLink(() => {
      focusedButton = connectionButtons.find((button) => button.focused);
    });

    const isState = (wanted: (typeof ConnectionState)[keyof typeof ConnectionState]) =>
      new DerivedProperty([channel.connectionStateProperty], (state) => state === wanted);
    const disconnectedProperty = isState(ConnectionState.DISCONNECTED);

    // ── Status line: device name and what it still needs, state, or the last error ─
    const statusProperty = new DerivedProperty(
      [
        channel.connectionStateProperty,
        channel.deviceNameProperty,
        channel.errorMessageProperty,
        channel.hasFreshReadingProperty,
        channel.zeroedProperty,
        labels.notConnectedStringProperty,
        labels.connectingStringProperty,
        labels.connectionLostStringProperty,
        labels.wrongSensorStringProperty,
        labels.waitingForDataStringProperty,
        labels.zeroNeededStringProperty,
        labels.deviceStatusPatternStringProperty,
      ],
      (
        state,
        name,
        error,
        fresh,
        zeroed,
        notConnected,
        connecting,
        lost,
        wrongSensor,
        waiting,
        zeroNeeded,
        pattern,
      ) => {
        if (state === ConnectionState.CONNECTED) {
          const need = fresh ? (zeroed ? null : zeroNeeded) : waiting;
          return need === null ? (name ?? "") : StringUtils.fillIn(pattern, { name: name ?? "", status: need });
        }
        if (state === ConnectionState.CONNECTING) {
          return connecting;
        }
        if (error === null) {
          return notConnected;
        }
        return error === CONNECTION_LOST ? lost : error === WRONG_SENSOR ? wrongSensor : error;
      },
    );
    const statusFillProperty = new DerivedProperty(
      [
        channel.connectionStateProperty,
        channel.errorMessageProperty,
        channel.zeroedProperty,
        BiomechanicsArmColors.textColorProperty,
        BiomechanicsArmColors.warningColorProperty,
      ],
      (state, error, zeroed, text, warning) =>
        (state === ConnectionState.DISCONNECTED && error !== null) || (state === ConnectionState.CONNECTED && !zeroed)
          ? warning
          : text,
    );
    const statusText = new Text(statusProperty, {
      font: FONT,
      fill: statusFillProperty,
      maxWidth: innerWidth,
      accessibleParagraph: new DerivedProperty(
        [a11y.controls.sensorStatusPatternStringProperty, options.title, statusProperty],
        (pattern, sensor, status) => StringUtils.fillIn(pattern, { sensor, status }),
      ),
    });

    // ── Connection buttons ─────────────────────────────────────────────────────
    const textButton = (
      label: TReadOnlyProperty<string>,
      accessibleName: TReadOnlyProperty<string>,
      listener: () => void,
      visibleProperty: TReadOnlyProperty<boolean>,
      maxWidth: number,
    ) =>
      new RectangularPushButton({
        ...FLAT_PANEL_PUSH_BUTTON_OPTIONS,
        content: new Text(label, { font: BUTTON_FONT, fill: LIGHT_SURFACE_TEXT_FILL, maxWidth }),
        accessibleName,
        visibleProperty,
        listener,
        xMargin: SENSOR_PANEL_SETTINGS.TEXT_BUTTON_X_MARGIN,
        yMargin: SENSOR_PANEL_SETTINGS.TEXT_BUTTON_Y_MARGIN,
      });

    // Synchronous listeners so the browser still sees a user gesture; connect() never rejects.
    const connectButton = (
      kind: TransportKindValue,
      label: TReadOnlyProperty<string>,
      accessibleName: TReadOnlyProperty<string>,
    ) => {
      const offered =
        kind === TransportKind.DEMO
          ? new DerivedProperty(
              [disconnectedProperty, options.demoModeProperty],
              (disconnected, demo) => disconnected && demo,
            )
          : new DerivedProperty([disconnectedProperty], (disconnected) => disconnected && isTransportAvailable(kind));
      return textButton(
        label,
        accessibleName,
        () => {
          channel.connect(kind).catch(() => undefined);
        },
        offered,
        SENSOR_PANEL_SETTINGS.CONNECT_BUTTON_MAX_WIDTH,
      );
    };

    const bluetoothButton = connectButton(
      TransportKind.BLUETOOTH,
      labels.bluetoothStringProperty,
      options.accessibleNames.bluetooth,
    );
    const usbButton = connectButton(TransportKind.USB, labels.usbStringProperty, options.accessibleNames.usb);
    const demoButton = connectButton(TransportKind.DEMO, labels.demoStringProperty, options.accessibleNames.demo);
    const disconnectButton = textButton(
      labels.disconnectStringProperty,
      options.accessibleNames.disconnect,
      () => {
        channel.disconnect().catch(() => undefined);
      },
      new DerivedProperty([disconnectedProperty], (disconnected) => !disconnected),
      innerWidth - 20,
    );

    connectionButtons.push(bluetoothButton, usbButton, demoButton, disconnectButton);
    channel.connectionStateProperty.lazyLink(() => {
      if (focusedButton && !focusedButton.visible) {
        // Disconnect takes over from a connect button, and the button last used from Disconnect.
        const connectButtons = [bluetoothButton, usbButton, demoButton];
        const lastUsed = { bluetooth: bluetoothButton, usb: usbButton, demo: demoButton }[
          channel.transportKindProperty.value ?? TransportKind.BLUETOOTH
        ];
        [disconnectButton, lastUsed, ...connectButtons].find((button) => button.visible)?.focus();
      }
      focusedButton = undefined;
    });

    // ── Announcements ──────────────────────────────────────────────────────────
    const announce = (pattern: TReadOnlyProperty<string>) =>
      options.announce(
        StringUtils.fillIn(pattern.value, { sensor: options.title.value, status: statusProperty.value }),
      );
    channel.connectionStateProperty.lazyLink((state) => {
      if (state === ConnectionState.CONNECTED) {
        announce(
          channel.zeroedProperty.value
            ? a11y.responses.sensorConnectedPatternStringProperty
            : a11y.responses.sensorConnectedZeroNeededPatternStringProperty,
        );
      } else if (state === ConnectionState.DISCONNECTED) {
        announce(a11y.controls.sensorStatusPatternStringProperty);
      }
    });
    channel.zeroedProperty.lazyLink((zeroed) => {
      if (!zeroed && channel.isConnected) {
        announce(a11y.responses.sensorZeroNeededPatternStringProperty);
      }
    });

    // ── Live reading ───────────────────────────────────────────────────────────
    const readoutProperty = new DerivedProperty(
      [
        options.displayValueProperty,
        channel.hasFreshReadingProperty,
        options.valuePattern,
        labels.noReadingStringProperty,
      ],
      (value, fresh, pattern, none) =>
        fresh ? StringUtils.fillIn(pattern, { value: toFixed(value, options.decimals) }) : none,
    );
    const readoutBackground = new Rectangle(0, 0, innerWidth, READOUT_HEIGHT, {
      cornerRadius: SENSOR_PANEL_SETTINGS.READOUT_BACKGROUND_CORNER_RADIUS,
      fill: BiomechanicsArmColors.chartBackgroundColorProperty,
      stroke: BiomechanicsArmColors.panelBorderColorProperty,
    });
    const readoutText = new Text(readoutProperty, {
      font: READOUT_FONT,
      fill: options.color,
      maxWidth: innerWidth - SENSOR_PANEL_SETTINGS.READOUT_TEXT_MAX_WIDTH_OFFSET,
    });
    readoutText.boundsProperty.link(() => {
      readoutText.center = readoutBackground.center;
    });

    // ── Zero and Reverse direction ─────────────────────────────────────────────
    const zeroButton = new RectangularPushButton({
      ...FLAT_PANEL_PUSH_BUTTON_OPTIONS,
      content: new Text(labels.zeroStringProperty, {
        font: BUTTON_FONT,
        fill: LIGHT_SURFACE_TEXT_FILL,
        maxWidth: SENSOR_PANEL_SETTINGS.ZERO_BUTTON_MAX_WIDTH,
      }),
      accessibleName: options.accessibleNames.zero,
      enabledProperty: channel.hasFreshReadingProperty,
      listener: () => {
        if (channel.zero()) {
          announce(a11y.responses.sensorZeroedPatternStringProperty);
        }
      },
      xMargin: SENSOR_PANEL_SETTINGS.ZERO_BUTTON_X_MARGIN,
      yMargin: SENSOR_PANEL_SETTINGS.ZERO_BUTTON_Y_MARGIN,
    });
    const reverseCheckbox = new Checkbox(
      channel.reversedProperty,
      new Text(labels.reverseDirectionStringProperty, {
        font: FONT,
        fill: BiomechanicsArmColors.textColorProperty,
        maxWidth: innerWidth - SENSOR_PANEL_SETTINGS.REVERSE_CHECKBOX_MAX_WIDTH_OFFSET,
      }),
      { ...BIOMECHANICS_ARM_CHECKBOX_OPTIONS, accessibleName: options.accessibleNames.reverse },
    );

    super(
      new VBox({
        align: "left",
        spacing: SENSOR_PANEL_SETTINGS.SPACING,
        children: [
          new Text(options.title, {
            font: new PhetFont({ size: SENSOR_PANEL_SETTINGS.TITLE_FONT_SIZE, weight: "bold" }),
            fill: options.color,
            maxWidth: innerWidth,
          }),
          statusText,
          new HBox({
            spacing: SENSOR_PANEL_SETTINGS.SPACING,
            children: [
              new Text(labels.connectStringProperty, {
                font: FONT,
                fill: BiomechanicsArmColors.textColorProperty,
                maxWidth: SENSOR_PANEL_SETTINGS.CONNECT_LABEL_MAX_WIDTH,
                visibleProperty: disconnectedProperty,
              }),
              bluetoothButton,
              usbButton,
              demoButton,
              disconnectButton,
            ],
          }),
          new Node({ children: [readoutBackground, readoutText] }),
          new HBox({ spacing: SENSOR_PANEL_SETTINGS.ITEM_5_SPACING, children: [zeroButton, reverseCheckbox] }),
          ...(options.showDiagnostics
            ? [
                new Text(channel.diagnosticProperty, {
                  font: new PhetFont(SENSOR_PANEL_SETTINGS.DIAGNOSTIC_FONT_SIZE),
                  fill: BiomechanicsArmColors.warningColorProperty,
                  maxWidth: innerWidth,
                }),
              ]
            : []),
        ],
      }),
      { minWidth: options.width, maxWidth: options.width },
    );

    this.traversalNodes = [statusText, ...connectionButtons, zeroButton, reverseCheckbox];
  }
}
