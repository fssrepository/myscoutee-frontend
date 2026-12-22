export function revenueAmountFormatter(language: string, currency: { currencyCode: string; fractionDigits: number }) {
  const digits = Math.max(0, Math.min(6, Math.trunc(Number(currency.fractionDigits) || 0)));
  const scale = 10 ** digits;
  const code = currency.currencyCode.trim().toUpperCase();
  let formatter: Intl.NumberFormat | undefined;
  try {
    formatter = new Intl.NumberFormat(language, {
      style: 'currency', currency: code, minimumFractionDigits: digits, maximumFractionDigits: digits
    });
  } catch {
    // Older reports may contain non-standard currency codes.
  }
  return (value: number | null | undefined): string => {
    const major = Math.trunc(Number(value) || 0) / scale;
    return formatter?.format(major) ?? `${code} ${major.toFixed(digits)}`.trim();
  };
}
