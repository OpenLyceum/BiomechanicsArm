import { BIOMECHANICS_ARM_PREFERENCES_NODE_SETTINGS } from "../BiomechanicsArmConstants.js";
/**
 * BiomechanicsArmPreferencesNode.ts
 *
 * Custom preferences UI shown in Preferences → Simulation. Controls are bound
 * to BiomechanicsArmPreferencesModel Properties (whose initial values come from
 * biomechanicsArmQueryParameters).
 */

import type { BooleanProperty, TReadOnlyProperty } from "scenerystack/axon";
import { Text, VBox } from "scenerystack/scenery";
import { PhetFont } from "scenerystack/scenery-phet";
import { Checkbox } from "scenerystack/sun";
import type { Tandem } from "scenerystack/tandem";
import BiomechanicsArmColors from "../BiomechanicsArmColors.js";
import BiomechanicsArmNamespace from "../BiomechanicsArmNamespace.js";
import { StringManager } from "../i18n/StringManager.js";
import type { BiomechanicsArmPreferencesModel } from "./BiomechanicsArmPreferencesModel.js";

export class BiomechanicsArmPreferencesNode extends VBox {
  public constructor(preferencesModel: BiomechanicsArmPreferencesModel, tandem?: Tandem) {
    const prefStrings = StringManager.getInstance().getPreferences();

    // The Preferences dialog is always white, so use the dark "light control surface"
    // colors (readable on white in both default and projector profiles), not textColorProperty
    // (which is near-white in default mode and would be invisible on the white dialog).
    const header = new Text(prefStrings.titleStringProperty, {
      font: new PhetFont({ size: BIOMECHANICS_ARM_PREFERENCES_NODE_SETTINGS.HEADER_FONT_SIZE, weight: "bold" }),
      fill: BiomechanicsArmColors.controlSurfaceTextColorProperty,
    });

    const checkbox = (property: BooleanProperty, label: TReadOnlyProperty<string>, tandemName: string) =>
      new Checkbox(
        property,
        new Text(label, {
          font: new PhetFont(BIOMECHANICS_ARM_PREFERENCES_NODE_SETTINGS.CHECKBOX_FONT_SIZE),
          fill: BiomechanicsArmColors.controlSurfaceTextColorProperty,
        }),
        {
          checkboxColor: BiomechanicsArmColors.controlSurfaceTextColorProperty,
          checkboxColorBackground: BiomechanicsArmColors.controlSurfaceColorProperty,
          spacing: BIOMECHANICS_ARM_PREFERENCES_NODE_SETTINGS.CHECKBOX_SPACING,
          accessibleName: label,
          ...(tandem && { tandem: tandem.createTandem(tandemName) }),
        },
      );

    super({
      align: "left",
      spacing: BIOMECHANICS_ARM_PREFERENCES_NODE_SETTINGS.SPACING,
      children: [
        header,
        checkbox(preferencesModel.demoModeProperty, prefStrings.demoModeStringProperty, "demoModeCheckbox"),
        checkbox(
          preferencesModel.decimalCommaCsvProperty,
          prefStrings.decimalCommaCsvStringProperty,
          "decimalCommaCsvCheckbox",
        ),
      ],
    });
  }
}

BiomechanicsArmNamespace.register("BiomechanicsArmPreferencesNode", BiomechanicsArmPreferencesNode);
