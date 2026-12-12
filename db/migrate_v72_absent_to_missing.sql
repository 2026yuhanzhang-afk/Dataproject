-- 旷工统一并入缺卡：月度汇总字段同步改名
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'attendance_monthly_summaries' AND column_name = 'absent_count'
  ) AND NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'attendance_monthly_summaries' AND column_name = 'missing_count'
  ) THEN
    ALTER TABLE attendance_monthly_summaries RENAME COLUMN absent_count TO missing_count;
  END IF;
END $$;

-- 历史旷工状态统一并入缺卡；考勤台账按“无打卡记录”展示缺卡
UPDATE attendance_records SET status = 'missing' WHERE status = 'absent';
