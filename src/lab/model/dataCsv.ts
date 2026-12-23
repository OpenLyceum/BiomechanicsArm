import { DATA_CSV_SETTINGS } from "../../BiomechanicsArmConstants.js";
/**
 * dataCsv.ts
 *
 * The recorded points as CSV text for a spreadsheet. Pure, so it can be tested
 * without a browser.
 *
 * The text starts with a byte-order mark, without which Excel on Windows reads
 * the file in the system code page and garbles the headings. Excel also splits
 * columns by the system's list separator: where decimals are written with a
 * comma, that is a semicolon.
 */

import { toFixed } from "scenerystack/dot";

export type DataPoint = {
  /** Sensor angle in degrees, after zero and Reverse direction. */
  readonly angleDegrees: number;
  /** String tension in newtons, after zero and Reverse direction. */
  readonly forceNewtons: number;
};

export const ANGLE_DECIMALS = 1;
export const FORCE_DECIMALS: number = DATA_CSV_SETTINGS.FORCE_DECIMALS;

/** One extra decimal in the file, so the spreadsheet is not limited by the display. */
const CSV_EXTRA_DECIMALS = 1;

const BYTE_ORDER_MARK = "\uFEFF";

const quote = (text: string): string => `"${text.replace(/"/g, '""')}"`;

export function dataCsv(
  points: readonly DataPoint[],
  angleHeading: string,
  forceHeading: string,
  decimalComma = false,
): string {
  const separator = decimalComma ? ";" : ",";
  const number = (value: number, decimals: number): string => {
    const text = toFixed(value, decimals);
    return decimalComma ? text.replace(".", ",") : text;
  };
  const lines = [[quote("#"), quote(angleHeading), quote(forceHeading)].join(separator)];
  points.forEach((point, index) => {
    lines.push(
      [
        index + 1,
        number(point.angleDegrees, ANGLE_DECIMALS + CSV_EXTRA_DECIMALS),
        number(point.forceNewtons, FORCE_DECIMALS + CSV_EXTRA_DECIMALS),
      ].join(separator),
    );
  });
  return `${BYTE_ORDER_MARK}${lines.join("\r\n")}\r\n`;
}
