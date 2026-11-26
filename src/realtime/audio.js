export const toInt16Array = (buffer) => {
  const evenLength = buffer.length - (buffer.length % 2);
  const aligned = Buffer.alloc(evenLength);
  buffer.copy(aligned, 0, 0, evenLength);
  return new Int16Array(aligned.buffer, aligned.byteOffset, evenLength / 2);
};

export const frameRms = (samples, start, end) => {
  let sum = 0;
  for (let i = start; i < end; i += 1) {
    const value = samples[i] / 32768;
    sum += value * value;
  }
  const count = end - start;
  return count > 0 ? Math.sqrt(sum / count) : 0;
};

export const mostFrequent = (values) => {
  const counts = new Map();
  for (const value of values) {
    if (!value) continue;
    counts.set(value, (counts.get(value) || 0) + 1);
  }
  let best = null;
  let bestCount = 0;
  for (const [value, count] of counts) {
    if (count > bestCount) {
      best = value;
      bestCount = count;
    }
  }
  return best;
};
