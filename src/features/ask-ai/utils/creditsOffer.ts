// Credits do not exist yet: the offer shows a price to learn if makers want
// them, and says so after Buy. The date ends the offer with no release.
// TODO: after this date, remove the offer and the effort picker, or sell credits.
const OFFER_ENDS = Date.UTC(2027, 0, 16);

export const creditsOfferOn = (): boolean => Date.now() < OFFER_ENDS;

export const CREDIT_PACK_USD = 5;
