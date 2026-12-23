/**
 * LabScreenSummaryContent.ts
 *
 * The accessible screen summary read by screen readers: what the play and
 * control areas hold, a live paragraph with both readings and the number of
 * points recorded, and a hint on how to start.
 */
import { DerivedProperty } from "scenerystack/axon";
import { toFixed } from "scenerystack/dot";
import { StringUtils } from "scenerystack/phetcommon";
import { ScreenSummaryContent } from "scenerystack/sim";
import { StringManager } from "../../i18n/StringManager.js";
import { ANGLE_DECIMALS, FORCE_DECIMALS } from "../model/dataCsv.js";
import type { LabModel } from "../model/LabModel.js";
import { ConnectionState, type ConnectionStateValue } from "../model/SensorChannel.js";

export class LabScreenSummaryContent extends ScreenSummaryContent {
  public constructor(model: LabModel) {
    const a11y = StringManager.getInstance().getLabA11yStrings();
    const labels = StringManager.getInstance().getLabelStrings();

    // The ScreenView lives for the whole sim, so this DerivedProperty is never disposed.
    const currentDetailsProperty = new DerivedProperty(
      [
        model.forceChannel.valueProperty,
        model.forceChannel.connectionStateProperty,
        model.angleDegreesProperty,
        model.angleChannel.connectionStateProperty,
        model.pointsProperty,
        a11y.currentDetailsPatternStringProperty,
        labels.forcePatternStringProperty,
        labels.anglePatternStringProperty,
        labels.notConnectedStringProperty,
        labels.waitingForDataStringProperty,
        model.forceChannel.hasFreshReadingProperty,
        model.angleChannel.hasFreshReadingProperty,
      ],
      (
        force,
        forceState,
        angle,
        angleState,
        points,
        pattern,
        forcePattern,
        anglePattern,
        notConnected,
        waiting,
        forceFresh,
        angleFresh,
      ) => {
        const noReading = (state: ConnectionStateValue) =>
          state === ConnectionState.CONNECTED ? waiting : notConnected;
        return StringUtils.fillIn(pattern, {
          force: forceFresh
            ? StringUtils.fillIn(forcePattern, { value: toFixed(force, FORCE_DECIMALS) })
            : noReading(forceState),
          angle: angleFresh
            ? StringUtils.fillIn(anglePattern, { value: toFixed(angle, ANGLE_DECIMALS) })
            : noReading(angleState),
          count: points.length,
        });
      },
    );

    super({
      playAreaContent: a11y.screenSummary.playAreaStringProperty,
      controlAreaContent: a11y.screenSummary.controlAreaStringProperty,
      currentDetailsContent: currentDetailsProperty,
      interactionHintContent: a11y.screenSummary.interactionHintStringProperty,
    });
  }
}
