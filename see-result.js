// SEE measures material on one square. Unknown is not a draw.
export const known = Number.isFinite;
export const nonLosing = value => known(value) && value >= 0;
export const profitableSee = value => known(value) && value > 0;
export const losing = value => known(value) && value < 0;
