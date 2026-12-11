/** Parse "minutes:seconds" into total seconds. */
export const parseDuration = (text: string): number => {
  const [minutes = 0, seconds = 0] = text.split(":").map(Number);
  return minutes + seconds;
};
