-- 공개 예제용 가상 데이터. 실제 테이블을 읽지 않는다.
SELECT
  day AS order_date,
  EXTRACT(DAY FROM day) AS sku_quantity,
  10000 * EXTRACT(DAY FROM day) AS payment_amount
FROM UNNEST(GENERATE_DATE_ARRAY(@start_date, @end_date)) AS day
