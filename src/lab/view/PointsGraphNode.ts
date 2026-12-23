import { POINTS_GRAPH_NODE_SETTINGS } from "../../BiomechanicsArmConstants.js";
/**
 * PointsGraphNode.ts
 *
 * The recorded points as a scatter plot of tension against angle (or, with the
 * axes swapped, angle against tension — the form of the handout's prediction
 * question). A ring marks the live reading, so the student can see where the
 * next point will land before recording it.
 *
 * Both axes always include zero and grow to fit the data. Screen readers get the
 * number of points and the ranges they span.
 */

import { DerivedProperty, Multilink, type TReadOnlyProperty } from "scenerystack/axon";
import {
  ChartRectangle,
  ChartTransform,
  GridLineSet,
  ScatterPlot,
  TickLabelSet,
  TickMarkSet,
} from "scenerystack/bamboo";
import { Range, toFixed, Vector2 } from "scenerystack/dot";
import { Shape } from "scenerystack/kite";
import { Orientation } from "scenerystack/phet-core";
import { StringUtils } from "scenerystack/phetcommon";
import { Circle, Node, Text } from "scenerystack/scenery";
import { PhetFont } from "scenerystack/scenery-phet";
import BiomechanicsArmColors from "../../BiomechanicsArmColors.js";
import { StringManager } from "../../i18n/StringManager.js";
import { ANGLE_DECIMALS, type DataPoint, FORCE_DECIMALS } from "../model/dataCsv.js";
import { axisRange, decimalsFor } from "./formatting.js";

const LABEL_FONT = new PhetFont(POINTS_GRAPH_NODE_SETTINGS.LABEL_FONT_SIZE);
const TICK_FONT = new PhetFont(POINTS_GRAPH_NODE_SETTINGS.TICK_FONT_SIZE);

/** Axis spans shown before any data: a half turn, and a few newtons. */
const DEFAULT_MAX_ANGLE: number = POINTS_GRAPH_NODE_SETTINGS.DEFAULT_MAX_ANGLE;
const DEFAULT_MAX_FORCE: number = POINTS_GRAPH_NODE_SETTINGS.DEFAULT_MAX_FORCE;

/** Preferred spacing of the angle axis, degrees. */
const ANGLE_STEP: number = POINTS_GRAPH_NODE_SETTINGS.ANGLE_STEP;

export type PointsGraphNodeOptions = {
  readonly viewWidth: number;
  readonly viewHeight: number;
};

export class PointsGraphNode extends Node {
  public constructor(
    pointsProperty: TReadOnlyProperty<readonly DataPoint[]>,
    axesSwappedProperty: TReadOnlyProperty<boolean>,
    liveAngleProperty: TReadOnlyProperty<number>,
    liveForceProperty: TReadOnlyProperty<number>,
    liveVisibleProperty: TReadOnlyProperty<boolean>,
    options: PointsGraphNodeOptions,
  ) {
    const labels = StringManager.getInstance().getLabelStrings();
    const { viewWidth, viewHeight } = options;

    const chartTransform = new ChartTransform({
      viewWidth,
      viewHeight,
      modelXRange: new Range(0, DEFAULT_MAX_ANGLE),
      modelYRange: new Range(0, DEFAULT_MAX_FORCE),
    });
    const chartRectangle = new ChartRectangle(chartTransform, {
      fill: BiomechanicsArmColors.chartBackgroundColorProperty,
      stroke: BiomechanicsArmColors.panelBorderColorProperty,
    });

    const gridOptions = {
      stroke: BiomechanicsArmColors.chartGridColorProperty,
      lineWidth: POINTS_GRAPH_NODE_SETTINGS.GRID_OPTIONS_LINE_WIDTH,
    };
    const xGrid = new GridLineSet(chartTransform, Orientation.HORIZONTAL, 30, gridOptions);
    const yGrid = new GridLineSet(chartTransform, Orientation.VERTICAL, 1, gridOptions);

    let xDecimals = 0;
    let yDecimals = 0;
    const tickLabel = (decimals: () => number) => (value: number) =>
      new Text(toFixed(value, decimals()), { font: TICK_FONT, fill: BiomechanicsArmColors.textColorProperty });
    const tickOptions = { edge: "min" as const, stroke: BiomechanicsArmColors.textColorProperty };
    const xTicks = new TickMarkSet(chartTransform, Orientation.HORIZONTAL, 30, tickOptions);
    const yTicks = new TickMarkSet(chartTransform, Orientation.VERTICAL, 1, tickOptions);
    const xTickLabels = new TickLabelSet(chartTransform, Orientation.HORIZONTAL, 30, {
      edge: "min",
      createLabel: tickLabel(() => xDecimals),
    });
    const yTickLabels = new TickLabelSet(chartTransform, Orientation.VERTICAL, 1, {
      edge: "min",
      createLabel: tickLabel(() => yDecimals),
    });

    const plot = new ScatterPlot(chartTransform, [], {
      radius: POINTS_GRAPH_NODE_SETTINGS.PLOT_RADIUS,
      fill: BiomechanicsArmColors.pointColorProperty,
    });
    const liveMarker = new Circle(POINTS_GRAPH_NODE_SETTINGS.LIVE_MARKER_RADIUS, {
      stroke: BiomechanicsArmColors.liveMarkerColorProperty,
      lineWidth: POINTS_GRAPH_NODE_SETTINGS.LIVE_MARKER_LINE_WIDTH,
      pickable: false,
    });
    const plotLayer = new Node({
      children: [plot, liveMarker],
      clipArea: Shape.rectangle(0, 0, viewWidth, viewHeight),
    });

    const xLabel = new Text("", { font: LABEL_FONT, maxWidth: viewWidth });
    const yLabel = new Text("", { font: LABEL_FONT, maxWidth: viewHeight, rotation: -Math.PI / 2 });

    const graphStrings = StringManager.getInstance().getLabA11yStrings().controls;
    const descriptionProperty = new DerivedProperty(
      [
        pointsProperty,
        axesSwappedProperty,
        graphStrings.graphEmptyStringProperty,
        graphStrings.graphEmptySwappedStringProperty,
        graphStrings.graphPatternStringProperty,
        graphStrings.graphSwappedPatternStringProperty,
      ],
      (points, swapped, empty, emptySwapped, pattern, swappedPattern) => {
        if (points.length === 0) {
          return swapped ? emptySwapped : empty;
        }
        const angles = points.map((point) => point.angleDegrees);
        const forces = points.map((point) => point.forceNewtons);
        return StringUtils.fillIn(swapped ? swappedPattern : pattern, {
          count: points.length,
          minAngle: toFixed(Math.min(...angles), ANGLE_DECIMALS),
          maxAngle: toFixed(Math.max(...angles), ANGLE_DECIMALS),
          minForce: toFixed(Math.min(...forces), FORCE_DECIMALS),
          maxForce: toFixed(Math.max(...forces), FORCE_DECIMALS),
        });
      },
    );

    super({
      children: [chartRectangle, xGrid, yGrid, xTicks, yTicks, xTickLabels, yTickLabels, plotLayer, xLabel, yLabel],
      accessibleParagraph: descriptionProperty,
    });

    // ── Axes and data ──────────────────────────────────────────────────────────
    Multilink.multilink(
      [pointsProperty, axesSwappedProperty, labels.angleAxisStringProperty, labels.tensionAxisStringProperty],
      (points, swapped, angleAxis, tensionAxis) => {
        const angleOnX = !swapped;
        const angles = axisRange(
          points.map((point) => point.angleDegrees),
          DEFAULT_MAX_ANGLE,
          ANGLE_STEP,
        );
        const forces = axisRange(
          points.map((point) => point.forceNewtons),
          DEFAULT_MAX_FORCE,
        );
        const x = angleOnX ? angles : forces;
        const y = angleOnX ? forces : angles;

        xDecimals = decimalsFor(x.step);
        yDecimals = decimalsFor(y.step);
        chartTransform.setModelXRange(new Range(x.min, x.max));
        chartTransform.setModelYRange(new Range(y.min, y.max));
        for (const set of [xGrid, xTicks, xTickLabels]) {
          set.setSpacing(x.step);
        }
        for (const set of [yGrid, yTicks, yTickLabels]) {
          set.setSpacing(y.step);
        }
        // Spacing may be unchanged while the decimals are not; rebuild the labels regardless.
        xTickLabels.invalidateTickLabelSet();
        yTickLabels.invalidateTickLabelSet();

        plot.setDataSet(
          points.map((point) =>
            angleOnX
              ? new Vector2(point.angleDegrees, point.forceNewtons)
              : new Vector2(point.forceNewtons, point.angleDegrees),
          ),
        );

        xLabel.string = angleOnX ? angleAxis : tensionAxis;
        yLabel.string = angleOnX ? tensionAxis : angleAxis;
        xLabel.fill = angleOnX ? BiomechanicsArmColors.angleColorProperty : BiomechanicsArmColors.forceColorProperty;
        yLabel.fill = angleOnX ? BiomechanicsArmColors.forceColorProperty : BiomechanicsArmColors.angleColorProperty;
        xLabel.centerX = viewWidth / 2;
        xLabel.top = viewHeight + POINTS_GRAPH_NODE_SETTINGS.X_LABEL_TOP_GAP;
        yLabel.centerY = viewHeight / 2;
        yLabel.right = POINTS_GRAPH_NODE_SETTINGS.RIGHT_RIGHT;
      },
    );

    // ── Live reading ───────────────────────────────────────────────────────────
    Multilink.multilink(
      [liveAngleProperty, liveForceProperty, liveVisibleProperty, axesSwappedProperty, pointsProperty],
      (angle, force, visible, swapped) => {
        const angleOnX = !swapped;
        liveMarker.visible = visible;
        if (visible) {
          liveMarker.center = chartTransform.modelToViewPosition(
            angleOnX ? new Vector2(angle, force) : new Vector2(force, angle),
          );
        }
      },
    );
  }
}
