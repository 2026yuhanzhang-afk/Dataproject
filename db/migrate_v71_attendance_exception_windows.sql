-- 打卡组：正常 / 迟到 / 早退三个时间范围（5 分钟精度）
ALTER TABLE attendance_rules ADD COLUMN IF NOT EXISTS late_start_time time without time zone;
ALTER TABLE attendance_rules ADD COLUMN IF NOT EXISTS late_end_time time without time zone;
ALTER TABLE attendance_rules ADD COLUMN IF NOT EXISTS early_start_time time without time zone;
ALTER TABLE attendance_rules ADD COLUMN IF NOT EXISTS early_end_time time without time zone;

-- 老数据回填：上班组默认正常结束后 3 小时为迟到窗口；下班组默认正常开始前 3 小时为早退窗口
UPDATE attendance_rules
SET late_start_time = COALESCE(late_start_time, punch_end_time),
    late_end_time = COALESCE(late_end_time, LEAST(punch_end_time + interval '3 hours', time '23:55'))
WHERE punch_type = 'check_in';

UPDATE attendance_rules
SET early_start_time = COALESCE(early_start_time, GREATEST(punch_start_time - interval '3 hours', time '00:00')),
    early_end_time = COALESCE(early_end_time, punch_start_time)
WHERE punch_type = 'check_out';

-- 旧数据把下班结束时间写成 23:59，统一归一到 5 分钟精度 23:55
UPDATE attendance_rules
SET punch_end_time = time '23:55',
    off_work_end_time = CASE WHEN off_work_end_time = time '23:59' THEN time '23:55' ELSE off_work_end_time END,
    work_deadline_time = CASE WHEN work_deadline_time = time '23:59' THEN time '23:55' ELSE work_deadline_time END
WHERE punch_end_time = time '23:59';
