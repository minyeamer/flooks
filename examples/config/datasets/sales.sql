-- 공개 예제용 가상 데이터. 실제 테이블을 읽지 않는다.
SELECT
  day AS order_date,
  IF(MOD(EXTRACT(DAY FROM day), 2) = 0, '온라인몰', '직영몰') AS shop,
  1 + MOD(EXTRACT(DAY FROM day), 7) AS order_count,
  1000 * EXTRACT(DAY FROM day) AS ad_cost,
  6000 * EXTRACT(DAY FROM day) AS supply_cost,
  EXTRACT(DAY FROM day) AS sku_quantity,
  10000 * EXTRACT(DAY FROM day) AS payment_amount
FROM UNNEST(GENERATE_DATE_ARRAY(@start_date, @end_date)) AS day
