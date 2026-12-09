import rates from '../../src/studio/donation-rates.json' with { type: 'json' };
import { StudioError } from './studio-config.mjs';

export const promotionCode = 'FOREST40';
// The whole final minute of December 31 Eastern is eligible.
export const promotionEnd = Date.parse('2027-01-01T00:00:00-05:00');

const cents = value => Number.isSafeInteger(value) && value >= 0 && value <= 1000000;

export function contribution({ artwork, revenueCents, feeCents, landedCents }, maxCents = 1000000) {
  const donationPercent = Object.hasOwn(rates, artwork) ? rates[artwork] : undefined;
  if (!Number.isInteger(donationPercent) || donationPercent < 0 || donationPercent > 100 ||
      ![revenueCents, feeCents, landedCents].every(value => Number.isSafeInteger(value) && value >= 0 && value <= maxCents) || landedCents === 0) return null;
  const beforeDonationCents = revenueCents - feeCents - landedCents;
  const donationCents = Math.floor((Math.max(0, beforeDonationCents) * donationPercent + 99) / 100);
  return { revenueCents, feeCents, landedCents, donationPercent, beforeDonationCents,
    donationCents, remainingCents: beforeDonationCents - donationCents };
}

function minimumContribution(order, payment) {
  const eligiblePrint = order.artwork === '75-leaves' && order.size === '9x12';
  if (!payment) return eligiblePrint && Date.now() < promotionEnd ? 100 : 500;
  const savedMinimum = order.promotionMargin?.minimumCents;
  if (savedMinimum === 500) return savedMinimum;
  if (savedMinimum !== 100 || !eligiblePrint) return null;

  // A payment's creation or last update is not proof of when Square captured it.
  const capturedAt = Date.parse(payment.card_details?.card_payment_timeline?.captured_at);
  return payment.status === 'COMPLETED' && Number.isFinite(capturedAt) && capturedAt < promotionEnd
    ? savedMinimum : 500;
}

export function promotionMargin(order, config, { actualFeeCents = 0, payment } = {}) {
  const { basisPoints, fixedCents } = config.promotionFeeReserve ?? {};
  const feeAvailable = Number.isInteger(basisPoints) && basisPoints > 0 && basisPoints <= 10000 && cents(fixedCents);
  const { printCents, shippingCents, totalCents, approvedSupplierCents } = order;
  const minimumCents = minimumContribution(order, payment);
  if (minimumCents === null || !feeAvailable || !config.destinationQuotes || order.promotionCode !== promotionCode ||
      ![printCents, shippingCents, totalCents, actualFeeCents, approvedSupplierCents].every(cents) ||
      totalCents < printCents + shippingCents || approvedSupplierCents <= 0) {
    throw new StudioError(409, 'This discount is unavailable. Your selection is unchanged. Remove the code to review the regular price.', 'PROMOTION_MARGIN_INPUT');
  }

  const reserveCents = Math.floor((totalCents * basisPoints + 9999) / 10000) + fixedCents;
  const feeCents = Math.max(reserveCents, actualFeeCents, order.promotionMargin?.feeCents ?? 0);
  const result = contribution({ artwork: order.artwork, revenueCents: printCents + shippingCents,
    feeCents, landedCents: approvedSupplierCents });
  if (!result || result.remainingCents < minimumCents) {
    throw new StudioError(409, 'This discount is unavailable. Your selection is unchanged. Remove the code to review the regular price.', 'PROMOTION_MARGIN_FLOOR');
  }
  return { ...result, reserveCents, minimumCents };
}
