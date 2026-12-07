// The two Mercari listings the demo "posts". They use the exact markup the
// mercari-resale parser reads (apps/domain/src/parsers/mercari-resale), so they go
// through the same parse -> score -> index path as scraped pages.

export function mercariItem(o) {
  return `<li class="mercari-item" data-item-id="${o.id}" data-status="${o.status}">
  <span class="mercari-title">${o.title}</span>
  <span class="mercari-price">${o.price}</span>
  <span class="mercari-condition">${o.condition}</span>
  <span class="mercari-listed-at">${o.listedAt}</span>
  <span class="mercari-sold-at">${o.soldAt ?? ""}</span>
  <span class="mercari-image-fingerprint">${o.photo}</span>
  <div class="mercari-description">${o.description}</div>
  <div class="mercari-seller" data-seller-id="${o.sellerId}">
    <span class="mercari-seller-reviews">${o.reviews}</span>
    <span class="mercari-seller-registered">${o.registered}</span>
    <span class="mercari-seller-bad-rate">0%</span>
  </div>
</li>`;
}

const ymd = (d, sep = "-") => d.toISOString().slice(0, 10).replaceAll("-", sep);
const daysAgo = (asOf, n) => new Date(Date.parse(`${asOf}T00:00:00Z`) - n * 86_400_000);

/** Too cheap, brand-new account, someone else's photo, wants to move to LINE. */
export function scamListing(asOf, donorPhoto) {
  return {
    id: "m90417",
    status: "on_sale",
    title: "NVIDIA GeForce RTX 4090 24GB 美品",
    price: "¥118,000",
    condition: "目立った傷や汚れなし",
    listedAt: asOf,
    photo: donorPhoto,
    description: "即決なら値引きします。詳細はLINEで連絡ください。",
    descriptionEn: "Discount if you buy now. Contact me on LINE for details.",
    sellerId: "u55120",
    reviews: "0",
    registered: ymd(daysAgo(asOf, 2), "/"),
  };
}

/** A "sale" at ~3x the market, from an ordinary-looking seller: a price pump. */
export function pumpSale(asOf) {
  return {
    id: "m90533",
    status: "sold",
    title: "NVIDIA GeForce RTX 4090 24GB 新品同様",
    price: "¥880,000",
    condition: "未使用に近い",
    listedAt: ymd(daysAgo(asOf, 1)),
    soldAt: asOf,
    photo: "7f3a9c21d4e8b605",
    description: "自作PCから取り外しました。箱あり。",
    descriptionEn: "Pulled from my custom PC. Box included.",
    sellerId: "u20871",
    reviews: "86",
    registered: "2021/03/14",
  };
}
