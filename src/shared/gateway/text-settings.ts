/** The desktop's label for a thinking budget ("Auto (unrestricted)", "512 tokens", "2K tokens"). */
export function reasoningBudgetLabel(value: number): string {
  if (value <= 0) {
    return 'Auto (unrestricted)'
  }
  return `${value >= 1024 ? `${value / 1024}K` : value} tokens`
}
