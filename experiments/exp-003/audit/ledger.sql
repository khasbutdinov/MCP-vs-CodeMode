-- Input is the frozen dataset as one JSON parameter. No benchmark tools,
-- reference builders, projections or answer comparators run inside this query.
WITH
fixture(doc) AS (VALUES (?)),
accounts AS (
  SELECT value ->> 'id' AS id, value ->> 'name' AS name, value ->> 'slug' AS slug,
         value ->> 'mrr_usd' AS mrr, value ->> 'status' AS status
  FROM fixture, json_each(doc, '$.customers')
),
refunds AS (
  SELECT DISTINCT value ->> 'customer' AS id
  FROM fixture, json_each(doc, '$.refunds')
  WHERE value ->> 'created' >= '2026-10-01' AND value ->> 'created' < '2027-01-01'
),
delinquent AS (
  SELECT id FROM accounts WHERE status = 'past_due'
  UNION
  SELECT value ->> 'customer' FROM fixture, json_each(doc, '$.invoices')
  WHERE value ->> 'status' = 'past_due'
  UNION
  SELECT value ->> 'customer' FROM fixture, json_each(doc, '$.subscriptions')
  WHERE value ->> 'status' = 'past_due'
),
tickets AS (
  SELECT tag.value AS slug,
         count(DISTINCT issue.value ->> 'id') AS open_count,
         count(DISTINCT issue.value ->> 'id') FILTER (WHERE issue.value ->> 'priority' = 1) AS p1,
         count(DISTINCT issue.value ->> 'id') FILTER (WHERE issue.value ->> 'priority' = 2) AS p2
  FROM fixture, json_each(doc, '$.issues') AS issue, json_each(issue.value, '$.labels') AS tag
  WHERE issue.value ->> 'state' NOT IN ('done', 'canceled')
  GROUP BY tag.value
),
traffic AS (
  SELECT value ->> 'account_slug' AS slug,
         max(value ->> 'value') FILTER (WHERE value ->> 'window' = 'prior_30d') AS prev,
         max(value ->> 'value') FILTER (WHERE value ->> 'window' = 'last_30d') AS recent
  FROM fixture, json_each(doc, '$.metrics')
  WHERE value ->> 'metric' = 'api_requests'
  GROUP BY value ->> 'account_slug'
),
facts AS (
  SELECT a.name, a.mrr, 12 * a.mrr AS arr,
         r.id IS NOT NULL AS refunded, d.id IS NOT NULL AS billing,
         coalesce(t.p1, 0) AS p1, coalesce(t.p2, 0) AS p2,
         coalesce(t.open_count, 0) AS open_count,
         coalesce(round(100.0 * (prev - recent) / nullif(prev, 0)), 0) AS drop_pct
  FROM accounts a
  LEFT JOIN refunds r ON a.id = r.id
  LEFT JOIN delinquent d ON a.id = d.id
  LEFT JOIN tickets t ON a.slug = t.slug
  LEFT JOIN traffic u ON a.slug = u.slug
),
scored AS (
  SELECT *, (refunded AND p1 + p2 > 0) AS at_risk,
         CASE WHEN drop_pct >= 30 THEN 35 WHEN drop_pct >= 15 THEN 20 ELSE 0 END
         + 25 * billing + 20 * (p1 > 0) + 12 * (p2 > 0) + min(12, 3 * open_count) AS score
  FROM facts
)
SELECT *, row_number() OVER (ORDER BY score DESC, mrr DESC) AS position,
       sum(refunded) OVER () AS refund_count, sum(at_risk) OVER () AS risk_count,
       sum(arr * at_risk) OVER () AS total_at_risk
FROM scored
ORDER BY position;
