import { EMPTY_RESALE_PARSE_RESULT, type ResaleSourceParser } from "../../contracts/index.js";

const yahooAuctionsParser: ResaleSourceParser = {
  sourceId: "yahoo_auctions",
  version: "0.0.0",
  parse: () => EMPTY_RESALE_PARSE_RESULT,
};

export default yahooAuctionsParser;
