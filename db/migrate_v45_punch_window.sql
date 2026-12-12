-- 打卡时段改为统一时间范围：上班 / 下班均使用 punch_start_time ~ punch_end_time
ALTER TABLE attendance_rules
  ADD COLUMN IF NOT EXISTS punch_start_time time,
  ADD COLUMN IF NOT EXISTS punch_end_time time;

-- 用旧的「截止时间 + 提前小时数」「下班开始 / 结束」回填区间
UPDATE attendance_rules SET
  punch_end_time = COALESCE(punch_end_time,
    CASE WHEN punch_type = 'check_in' THEN COALESCE(work_deadline_time, '09:00'::time)
         ELSE COALESCE(off_work_end_time, '23:59'::time) END),
  punch_start_time = COALESCE(punch_start_time,
    CASE WHEN punch_type = 'check_in'
         THEN COALESCE(work_deadline_time, '09:00'::time) - make_interval(hours => COALESCE(work_start_before_hours, 3))
         ELSE COALESCE(off_work_start_time, '17:30'::time) END);
