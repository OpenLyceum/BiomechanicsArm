/**
 * BiomechanicsArmPreferencesModel.ts
 *
 * Model for the simulation-specific preferences shown in Preferences →
 * Simulation. Each preference Property takes its initial value from the
 * corresponding query parameter in biomechanicsArmQueryParameters.
 *
 * Demo mode offers simulated sensors on a simulated arm, so the sim can be
 * explored (or demonstrated) with no hardware. The CSV preference suits spreadsheets
 * on systems that write decimals with a comma.
 */

import { BooleanProperty } from "scenerystack/axon";
import type { Tandem } from "scenerystack/tandem";
import BiomechanicsArmNamespace from "../BiomechanicsArmNamespace.js";
import biomechanicsArmQueryParameters from "./biomechanicsArmQueryParameters.js";

export class BiomechanicsArmPreferencesModel {
  /** Offer the simulated sensors; initial value comes from the `demo` query parameter. */
  public readonly demoModeProperty: BooleanProperty;

  /** Decimal commas and semicolons in the CSV; initial value from the `decimalCommaCsv` query parameter. */
  public readonly decimalCommaCsvProperty: BooleanProperty;

  public constructor(tandem?: Tandem) {
    this.demoModeProperty = new BooleanProperty(
      biomechanicsArmQueryParameters.demo,
      tandem ? { tandem: tandem.createTandem("demoModeProperty") } : undefined,
    );
    this.decimalCommaCsvProperty = new BooleanProperty(
      biomechanicsArmQueryParameters.decimalCommaCsv,
      tandem ? { tandem: tandem.createTandem("decimalCommaCsvProperty") } : undefined,
    );
  }

  public reset(): void {
    this.demoModeProperty.reset();
    this.decimalCommaCsvProperty.reset();
  }
}

BiomechanicsArmNamespace.register("BiomechanicsArmPreferencesModel", BiomechanicsArmPreferencesModel);
