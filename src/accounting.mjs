const STROOPS_PER_XLM = 10_000_000n;

export function parseXlm(value) {
  const input = String(value).trim();
  if (input.length > 30) throw new Error('XLM amount is too large.');
  const match = /^(0|[1-9]\d*)(?:\.(\d{1,7}))?$/.exec(input);
  if (!match) throw new Error('Enter a positive XLM amount with up to 7 decimal places.');
  const whole = BigInt(match[1]);
  const fraction = BigInt((match[2] ?? '').padEnd(7, '0') || '0');
  const stroops = whole * STROOPS_PER_XLM + fraction;
  if (stroops <= 0n) throw new Error('Amount must be greater than zero.');
  return stroops;
}

export function formatXlm(stroops) {
  const value = BigInt(stroops);
  const whole = value / STROOPS_PER_XLM;
  const fraction = (value % STROOPS_PER_XLM).toString().padStart(7, '0').replace(/0+$/, '');
  return fraction ? `${whole}.${fraction}` : whole.toString();
}

export function canCharge({ budget, spent, price }) {
  const limit = BigInt(budget);
  const alreadySpent = BigInt(spent);
  const nextPrice = BigInt(price);
  return alreadySpent >= 0n && nextPrice > 0n && alreadySpent + nextPrice <= limit;
}

export function remainingBudget({ budget, spent }) {
  const remaining = BigInt(budget) - BigInt(spent);
  return remaining > 0n ? remaining : 0n;
}
