import { AbsoluteFill } from "remotion";
import { ListingCard, RawMarkup } from "../components/ListingCard";
import { Appear, Caption, Kicker } from "../components/Text";
import { C } from "../theme";

export function Listing() {
  return (
    <AbsoluteFill style={{ background: C.bg, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 60, paddingBottom: 90 }}>
      <Appear at={6}>
        <ListingCard />
      </Appear>
      <Appear at={70} style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        <Kicker>What the scraper receives</Kicker>
        <RawMarkup />
      </Appear>
      <Caption at={10}>A new RTX 4090 listing just went up on Mercari.</Caption>
    </AbsoluteFill>
  );
}
