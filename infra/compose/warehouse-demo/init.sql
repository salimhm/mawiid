\set ON_ERROR_STOP on
\getenv ro_password WAREHOUSE_RO_PASSWORD

CREATE SCHEMA analytics;

CREATE TABLE analytics.sale (
  sale_id SERIAL PRIMARY KEY,
  city TEXT NOT NULL,
  sold_on DATE NOT NULL,
  amount_mad NUMERIC(14, 2) NOT NULL,
  client TEXT NOT NULL
);

INSERT INTO analytics.sale (city, sold_on, amount_mad, client) VALUES
  ('Casablanca', '2026-07-14', 2412300.00, 'Atlas Foods'),
  ('Casablanca', '2026-08-20', 1400000.00, 'Atlas Foods'),
  ('Casablanca', '2026-09-03', 1000000.00, 'Kasbah Retail'),
  ('Rabat', '2026-07-02', 1150000.00, 'Rif Market'),
  ('Rabat', '2026-09-18', 1000000.00, 'Atlas Foods'),
  ('Tanger', '2026-08-11', 1980450.50, 'Detroit Trading'),
  ('Marrakech', '2026-09-25', 1200000.00, 'Kasbah Retail'),
  ('Casablanca', '2026-04-09', 2500000.00, 'Atlas Foods'),
  ('Casablanca', '2026-05-30', 2000000.00, 'Rif Market'),
  ('Rabat', '2026-06-12', 2000000.00, 'Rif Market'),
  ('Tanger', '2026-05-05', 1700000.00, 'Detroit Trading'),
  ('Marrakech', '2026-04-21', 950000.00, 'Kasbah Retail');

CREATE VIEW analytics.v_sales_by_city_quarter AS
SELECT
  city,
  to_char(sold_on, 'YYYY') || '-Q' || to_char(sold_on, 'Q') AS quarter,
  SUM(amount_mad) AS total_sales_mad,
  COUNT(*)::INTEGER AS orders,
  (ARRAY_AGG(client ORDER BY amount_mad DESC))[1] AS top_client
FROM analytics.sale
GROUP BY city, to_char(sold_on, 'YYYY'), to_char(sold_on, 'Q');

CREATE ROLE mawiid_gate_ro LOGIN PASSWORD :'ro_password';
GRANT USAGE ON SCHEMA analytics TO mawiid_gate_ro;
GRANT SELECT ON analytics.v_sales_by_city_quarter TO mawiid_gate_ro;
ALTER ROLE mawiid_gate_ro SET default_transaction_read_only = on;
ALTER ROLE mawiid_gate_ro SET statement_timeout = '10s';
