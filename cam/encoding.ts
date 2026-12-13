// Extension point only. No image data is transformed. Preserve IDs and never mutate the rollout.
export function outbound<T>(part: T): T {
  return part;
}
