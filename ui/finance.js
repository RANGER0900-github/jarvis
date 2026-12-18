'use strict';
// Nominal annual SIP return divided by 12. Contributions at the start of each month.
// Deposit projection uses the equivalent monthly growth of quarterly compounding.
function calculateSIP(params, bank) {
  const { monthly, years, rate, step } = params;
  if (
    ![monthly, years, rate, step].every(Number.isFinite) ||
    monthly < 1 ||
    monthly > 1e7 ||
    !Number.isInteger(years) ||
    years < 1 ||
    years > 50 ||
    rate < -50 ||
    rate > 50 ||
    step < 0 ||
    step > 30
  )
    throw Error('Check the investment inputs.');
  const term = bank?.terms.find((t) => years >= t.min && (years < t.max || (years === t.max && t.inclusive)));
  let paid = 0,
    sip = 0,
    rd = 0;
  const points = [];
  for (let i = 0; i < years; i++) {
    const amount = monthly * (1 + step / 100) ** i;
    for (let m = 0; m < 12; m++) {
      paid += amount;
      sip = (sip + amount) * (1 + rate / 1200);
      if (term) rd = (rd + monthly) * (1 + term.rate / 400) ** (1 / 3);
    }
    points.push({ year: i + 1, paid, sip, rd });
  }
  const valid = term && paid < 3e7 && monthly >= 50 && monthly % 50 === 0 && step === 0;
  return { paid, sip, gain: sip - paid, points, rd: valid ? rd : null, term: valid ? term : null };
}
if (typeof module !== 'undefined') module.exports = { calculateSIP };
