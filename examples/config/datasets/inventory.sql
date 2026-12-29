SELECT
  @start_date AS snapshot_day,
  DATETIME(@start_date, TIME '08:45:00') AS collected_at,
  CONCAT('Item ', CAST(i AS STRING)) AS item_name,
  CONCAT('Lot ', CAST(j AS STRING)) AS lot_name,
  DATE_ADD(@start_date, INTERVAL (i * 4 - j * 3) DAY) AS expiry,
  i * j + @slot AS units
FROM UNNEST(GENERATE_ARRAY(1, 8)) AS i
CROSS JOIN UNNEST(GENERATE_ARRAY(1, 2)) AS j
