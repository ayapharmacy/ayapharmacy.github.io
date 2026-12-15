import type { ClaimPayment, ClaimRow } from './api';

const EPS = 0.005;

/** الدفعات المسجّلة على المطالبة (ممكن تكون فاضية). */
export const paymentsOf = (claim: ClaimRow): ClaimPayment[] => claim.payments ?? [];

/**
 * إجمالي المدفوع من المطالبة.
 * مطالبة قديمة اتقفلت بـ«دفعتها» من غير دفعات مسجّلة بتتحسب مدفوعة بالكامل.
 */
export function claimPaid(claim: ClaimRow): number {
    const list = paymentsOf(claim);
    const sum = list.reduce((s, p) => s + p.amount, 0);
    if (list.length) return Math.round(sum * 100) / 100;
    return claim.settled ? claim.amount : 0;
}

/** اللي لسه متبقي على المطالبة. */
export function claimRemaining(claim: ClaimRow): number {
    return Math.max(0, Math.round((claim.amount - claimPaid(claim)) * 100) / 100);
}

/** المطالبة خلصت خلاص (مدفوعة بالكامل). */
export const isClaimSettled = (claim: ClaimRow): boolean => claimRemaining(claim) <= EPS;

/** اتدفع جزء منها ولسه فيه باقي. */
export function isClaimPartial(claim: ClaimRow): boolean {
    const paid = claimPaid(claim);
    return paid > EPS && claimRemaining(claim) > EPS;
}

/** مطالبة قديمة اتقفلت بالزرار القديم من غير أي دفعات مسجّلة. */
export const isLegacySettled = (claim: ClaimRow): boolean => claim.settled && paymentsOf(claim).length === 0;
