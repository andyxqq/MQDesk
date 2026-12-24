import { ranges } from "./searchRanges";

self.onmessage = ({ data }) => {
  const { query, exclude, matchCase, rows, text } = data;
  const flags = matchCase ? "" : "i";
  const positive = query && new RegExp(query, flags);
  const negative = exclude && new RegExp(exclude, flags);
  if (rows) {
    postMessage(
      rows.map(
        ([topic, body]: string[]) =>
          (!negative || !negative.test(body)) &&
          (!positive || positive.test(topic) || positive.test(body)),
      ),
    );
  } else {
    postMessage(ranges(text, new RegExp(query, flags + "g")));
  }
};
