const DECIMALS = 3;

/** A coordinate for an exported drawing in millimetres, to a thousandth. */
export const svgNumber = (value: number): string => String(Number(value.toFixed(DECIMALS)));
