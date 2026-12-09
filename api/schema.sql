-- koe-listen: anonymous listening-test answers. No IP, User-Agent, cookie or time of day is stored.
CREATE TABLE IF NOT EXISTS responses (
  submission_id TEXT PRIMARY KEY,                                   -- random UUID made by the browser; used only against double sending
  test          TEXT NOT NULL CHECK (test IN ('listen1', 'listen2')),
  schema        INTEGER NOT NULL,
  stim          TEXT NOT NULL,                                      -- which stimulus set (manifest seed)
  received_on   TEXT NOT NULL,                                      -- UTC date only
  survey        TEXT,                                               -- JSON of the optional multiple-choice answers
  result        TEXT NOT NULL,                                      -- JSON {summary, items[, rot]} as in the pages' download
  flags         TEXT                                                -- e.g. "fast,noplay": for the pre-registered exclusions
);
CREATE INDEX IF NOT EXISTS responses_day ON responses (received_on);
CREATE INDEX IF NOT EXISTS responses_test ON responses (test);
