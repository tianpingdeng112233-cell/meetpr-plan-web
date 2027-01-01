// Wire types — mirror the MeetPR backend (src/routes/{auth,plans,exercises},
// src/handlers/coach-students). Decimals arrive as strings; keep them strings.

export type UserRole = 'coach' | 'coached_student' | 'self_train_student' | 'admin'
export type IntensityModeWire = 'weight' | 'rpe'
export type LoadModeWire = 'free_weight' | 'bodyweight' | 'pct' | 'rpe' | 'rir' | 'weight_range' | 'rpe_range' | 'fixed_weight'
export type PctAnchorWire = 'one_rm' | 'e1rm' | 'top_set'
/** The API enum accepts `one_rm`; writes use null for the agreed default-1RM representation. */
export type PctAnchorRequestWire = Exclude<PctAnchorWire, 'one_rm'>
export type SetType = 'warmup' | 'working' | 'failed' | 'amrap' | 'backoff'
export type PlanStatus = 'draft' | 'published' | 'completed' | 'paused'

export interface AuthUser {
  id: string
  phone: string | null
  needsPhone?: boolean
  role: UserRole
  createdAt: string
  /** Not returned by /auth/login; optional until the backend provides GET /me. */
  display_name?: string | null
}
export interface LoginResponse {
  needsPhone?: boolean
  user: AuthUser
  accessToken: string
  refreshToken: string
}
export interface TokenPair {
  accessToken: string
  refreshToken: string
}

export interface CoachStudent {
  bound_at?: string | null
  /** Optional while backend 059 rolls out; absent/null means no service term. */
  service_until?: string | null
  id: string
  display_name: string
  status: 'active' | 'in_evaluation'
  evaluation: { id: string; expected_end_at: string; overdue: boolean } | null
  /** Optional until backend 057 has reached every environment. */
  alias?: string | null
  bond_status?: 'active' | 'ended'
  ended_at?: string | null
  today?: { state: 'completed' | 'scheduled' | 'rest'; completed_at: string | null } | null
  pending_video_count?: number
}

export type MeetEvent = 'three_lift' | 'bench' | 'deadlift'

export interface StudentOnboardingProfile {
  deadlift_style: 'conventional' | 'sumo' | null
  gender?: string | null
  birth_date?: string | null
  height_cm?: string | null
  weight_kg?: string | null
  training_years?: number | null
  squat_1rm_kg?: string | null
  bench_1rm_kg?: string | null
  deadlift_1rm_kg?: string | null
  squat_stance?: string | null
  bench_grip?: string | null
  training_days?: string[] | null
  injury_notes?: string | null
  injury_areas?: string[] | null
  is_competing?: boolean | null
  competition_date?: string | null
  competition_event?: MeetEvent
  target_weight_class?: string | null
  note_to_coach?: string | null
}

export interface TopSet {
  to_failure?: boolean
  weight_kg: string
  reps: number
  intensity: string | null
}

export interface TrackingDay {
  date: string
  e1rm: { value: string; backfilled: boolean } | null
  volume_real_kg: string
  volume_backfilled_kg: string
  rpe_sum_real: string
  rpe_count_real: number
  top_real: TopSet | null
  top_backfilled: TopSet | null
  intensity_buckets: IntensityDistribution
  /** Indices 0–7 correspond to 1 through 8+ reps. */
  rep_buckets: number[]
}

export type TrackingDaily = Record<LiftFamily, TrackingDay[]>

export interface ExerciseStatsOverview {
  /** Backend 090, sorted ascending within each lift. */
  tracking_daily?: TrackingDaily
  exercises: { exercise_id: string; name: string; session_count: number; last_logged_at: string }[]
  one_rm: { squat: string | null; bench: string | null; deadlift: string | null }
  /** Rolling e1RM per competition-lift family; optional until every backend deploy carries it. */
  e1rm?: {
    squat: { value: string; computed_at: string } | null
    bench: { value: string; computed_at: string } | null
    deadlift: { value: string; computed_at: string } | null
  }
  /** Optional while the tracking-dashboard backend contract rolls out. */
  e1rm_series?: Record<LiftFamily, E1rmFamilySeries>
  /** Optional while the tracking-dashboard backend contract rolls out. */
  weekly_volume?: WeeklyTrainingVolume[]
  /** Optional while the tracking-dashboard backend contract rolls out. */
  weekly_family_metrics?: Record<LiftFamily, WeeklyFamilyMetric[]>
  /** Optional while the tracking-dashboard backend contract rolls out. */
  intensity_distribution?: Record<LiftFamily, IntensityDistribution>
  /** Optional while the tracking-dashboard backend contract rolls out. */
  rep_distribution?: Record<LiftFamily, RepDistributionBucket[]>
  last_trained_at: string | null
  recent_4w: { trained_days: number; total_planned_days: number; completion_rate: number }
}
export type E1rmTrend = 'up' | 'flat' | 'down' | 'new'
export interface E1rmFamilySeries {
  points: { date: string; value: string }[]
  trend: E1rmTrend
}
export interface WeeklyTrainingVolume {
  week_start: string
  volume_kg: string
  avg_rpe: string | null
  volume_by_family: Record<LiftFamily | 'other', string>
}
export interface WeeklyFamilyMetric {
  week_start: string
  volume_kg: string
  avg_rpe: string | null
  top_set_intensity: string | null
}
export interface IntensityDistribution {
  lt70: number
  b70_80: number
  b80_90: number
  gte90: number
}
export interface RepDistributionBucket {
  reps: number
  count: number
}
/** One row of GET /students/:id/sets — a student-logged (or coach-assumed) set. */
export interface StudentSetLog {
  to_failure?: boolean
  id: string
  student_id: string
  plan_exercise_id: string | null
  plan_day_id?: string | null
  exercise_id: string
  set_index: number
  weight_kg: string | null
  reps: number
  rpe: string | null
  actual_rir?: number | null
  coach_rpe: string | null
  completed: boolean
  failed: boolean
  assumed: boolean
  filled_by?: 'hold' | 'silent' | null
  adhoc: boolean
  logged_date: string
  logged_at: string
}

export interface ExerciseHistorySet {
  to_failure?: boolean
  set_index: number
  weight_kg: string | null
  reps: number
  rpe: string | null
  actual_rir?: number | null
  completed: boolean
  failed: boolean
  assumed: boolean
  has_video: boolean
  video_id?: string | null
  /** Spec 080: set the system filled in (recent_bricks / filtered_sessions only). */
  filled_by?: 'hold' | 'silent' | null
}
export interface ExerciseHistorySession {
  date: string
  prescribed?: { sets: number; reps: number; to_failure?: boolean }
  /** backend spec 080: present on filtered_sessions from servers with recent_bricks. */
  plan_exercise_id?: string
  planned_sets?: PlanSetResponse[]
  sets: ExerciseHistorySet[]
}
/** backend spec 080: one plan exercise on one training day, with its current plan_sets. */
export interface ExerciseHistoryBrick {
  date: string
  plan_exercise_id: string
  /** reps is null when the sets prescribe different reps; null overall without plan_sets. */
  prescribed: { sets: number; reps: number | null; to_failure?: boolean } | null
  planned_sets: PlanSetResponse[]
  sets: ExerciseHistorySet[]
}
export interface ExerciseStatsDetail {
  rep_prs: { reps: number; weight_kg: string; logged_at: string; source: 'imported' | 'logged' }[]
  recent_sessions: ExerciseHistorySession[]
  /** backend spec 080; absent on older servers. */
  recent_bricks?: ExerciseHistoryBrick[]
  filtered_sessions?: ExerciseHistorySession[]
  by_set_count: Record<string, { date: string; set_count: number; best_weight_kg: string; total_reps: number; completed_sets: number }[]>
  e1rm: { value: string; computed_at: string } | null
  one_rm_reference: string | null
}

export interface BindRequestOnboarding extends StudentOnboardingProfile {
  completed: boolean
  upload_count: number
}
export interface CoachBindRequest {
  id: string
  student_id: string
  display_name: string
  submitted_at: string
  expired_at: string
  masked_phone?: string | null
  invite_code?: string | null
  previously_ended_at?: string | null
  onboarding: BindRequestOnboarding
}
export interface StudentVideo {
  to_failure?: boolean
  video_locked?: boolean
  id: string
  set_log_id: string | null
  plan_exercise_id: string | null
  content_type: string
  size_bytes: number
  filename: string
  created_at: string
  logged_at: string | null
  exercise_name?: string | null
  name_en?: string | null
  set_index?: number | null
  weight_kg?: string | null
  reps?: number | null
  rpe?: string | null
  coach_rpe?: string | null
  viewed_at?: string | null
}
export type VideoMarkerLevel = 'info' | 'warn' | 'bad'
export interface VideoMarker {
  id: string
  video_id: string
  coach_id: string
  time_ms: number
  level: VideoMarkerLevel
  note: string
  created_at: string
  attachment_id?: string | null
  annotation_url?: string | null
  annotation_expires_in?: number | null
}
export interface CreateVideoMarkerPayload {
  time_ms: number
  /** Omitted by the UI since the single-tier decision (2026-07-31); backend defaults to 'info'. */
  level?: VideoMarkerLevel
  note: string
  /** Links the coach's annotation frame (chat_image attachment) to the marker. */
  attachment_id?: string
}
export interface CoachFeedbackPayload {
  student_id: string
  day_date: string | null
  plan_exercise_id: string | null
  video_id: string | null
  text: string
}
export interface CoachFeedbackResponse {
  removed?: boolean
  id: string
  coach_id: string
  student_id: string
  day_date: string | null
  plan_exercise_id: string | null
  video_id: string | null
  text: string
  posted_at: string
  read_at: string | null
}
export interface InviteCode {
  id: string
  code: string
  type: string
  revoked_at: string | null
  expires_at: string | null
  max_uses: number | null
  used_count: number
}

export interface ChatReadCursor {
  message_id: string
  seq: number
}

export interface ChatLastMessage {
  removed?: boolean
  id: string
  seq: number
  kind: string
  preview: string
  created_at: string
  sender_id: string
}

export interface ChatConversation {
  id: string
  other_party: { id: string; display_name: string }
  first_unread_at?: string | null
  last_message: ChatLastMessage | null
  last_message_at: string | null
  unread_count: number
  my_last_read: ChatReadCursor | null
  other_last_read: ChatReadCursor | null
}

interface ChatSetRefV1Base {
  v: 1
  exercise_name: string
  /** Optional read-side display metadata; canonical writes still use exercise_name. */
  name_en?: string | null
  set_number: number
  set_total: number | null
  weight_kg: string | null
  reps: number | null
  reps_max: number | null
  rpe: string | null
  actual_rir?: number | null
  day_date: string
}

/**
 * `source` discriminates which id is present — the two are mutually exclusive
 * per §11.1. Modelling it as a union stops callers constructing states the
 * runtime guard would reject, e.g. `planned` with a null `plan_set_id`.
 */
export type ChatSetRefV1 =
  | (ChatSetRefV1Base & { source: 'logged'; set_log_id: string; plan_set_id: null })
  | (ChatSetRefV1Base & { source: 'planned'; set_log_id: null; plan_set_id: string })

export interface ChatExerciseRefV1 {
  v: 1
  exercise_name: string
  day_date: string
  plan_day_id: string | null
  plan_exercise_id: string | null
  exercise_id: string
}

export interface ChatMessage {
  removed?: boolean
  id: string
  conversation_id: string
  seq: number
  sender_id: string
  kind: 'text' | 'image' | (string & {})
  body: string | null
  attachment_id: string | null
  image_url: string | null
  image_expires_in: number | null
  exercise_ref?: unknown | null
  set_ref: unknown | null
  video_id?: string | null
  poster_url?: string | null
  video_locked?: boolean
  video_url: string | null
  video_expires_in: number | null
  client_id: string
  created_at: string
}

export interface ChatMessagePage {
  messages: ChatMessage[]
  meta: {
    other_last_read: ChatReadCursor | null
    has_more: boolean
  }
}

export interface ChatReadState {
  my_last_read: ChatReadCursor
  unread_count: number
}

export type MessagesQuery =
  | { mode: 'latest'; limit?: number }
  | { mode: 'since'; seq: number; limit?: number }
  | { mode: 'before'; seq: number; limit?: number }

export interface PlanResponse {
  imported_history?: boolean
  date_estimated?: boolean
  group?: { id: string; name: string; position: number; size: number } | null
  /** Optional on older servers; breaks ties between blocks with the same start date. */
  published_at?: string | null
  id: string
  coach_id: string | null
  trainee_id: string
  name: string
  start_date: string
  end_date: string
  plan_weeks: number
  /** Legacy-compatible derived weekday of start_date: 1=Monday … 7=Sunday. */
  anchor_weekday?: number | null
  source: string
  source_template_id: string | null
  status: PlanStatus
  kind: string
  created_at: string
  updated_at: string
  total_shift_days: number
  latest_shift_created_at: string | null
  latest_shift: PlanShiftSummary | null
  /** Coach-only additive field from backend spec 044; absent on older servers. */
  pending_revision_saved_at?: string | null
}

export interface PlanShiftSummary {
  batch_id: string
  actor_role: 'coach' | 'coached_student'
  anchor_date: string
  offset_days: number
  created_at: string
}

export interface ShiftPlanResponse {
  batch_id: string
  anchor_date: string
  offset_days: number
  shifted_days: { day_id: string; shifted_to_date: string }[]
  skipped_completed_day_ids: string[]
  total_shift_days: number
}

export interface SetReferenceFields {
  ref_row_key?: string | null
  ref_set_number?: number | null
  pct_lift?: LiftFamily | null
}

export interface PlanSetResponse extends SetReferenceFields {
  id: string
  plan_exercise_id: string
  set_number: number
  target_reps: number
  target_reps_max: number | null
  intensity_mode: IntensityModeWire
  target_value: string
  load_mode?: LoadModeWire | null
  target_pct?: string | null
  pct_anchor?: PctAnchorWire | null
  target_rpe?: string | null
  rir_target?: number | null
  rpe_low?: string | null
  rpe_high?: string | null
  weight_low?: string | null
  weight_high?: string | null
  top_set_drop_kg?: string | null
  target_weight?: string | null
  set_type: SetType
  rest_seconds: number | null
  coach_note: string | null
  created_at: string
}
export type Tempo = { seconds: number; phase: string | null }[]

export interface PlanExerciseResponse {
  tempo?: Tempo | null
  tempo_label?: string | null
  tempo_text?: string | null
  row_key?: string
  id: string
  plan_day_id: string
  exercise_id: string
  is_main_lift: boolean
  sort_order: number
  target: string | null
  /** backend spec 016; optional while production rolls out the new contract */
  has_logs?: boolean
  notes: string | null
  sets: PlanSetResponse[]
}
export interface DaySkip {
  id: string
  status: 'pending' | 'approved' | 'declined'
  reason: string
  requested_at: string
  decided_at: string | null
}
export interface PlanDayResponse {
  skip?: DaySkip | null
  warmup_overrides?: WarmupOverrides | null
  warmup_frozen?: boolean
  warmup?: { keys: string[]; done_at: string | null } | null
  /** Coach-only slot reserved for future programming; absent on older servers. */
  is_placeholder?: boolean
  is_rest?: boolean
  id: string
  plan_id: string
  day_of_week: number // 1..7
  week_number: number // 1..52
  sort_order: number
  shifted_to_date: string | null
  /** Coach's date before an active athlete move, including any coach shifts. */
  coach_date?: string | null
  /** Optional while older backend responses without progress metadata remain in circulation. */
  completed_at?: string | null
  /** Optional while older backend responses without progress metadata remain in circulation. */
  completion_source?: string | null
  exercises: PlanExerciseResponse[]
}
export interface PlanWithChildren extends PlanResponse {
  warmup_contents?: Record<string, { name: string; items: SavedWarmupItem[] }>
  rest_days_enabled?: boolean
  /** Server keeps empty training days coach-only after publication; absent on older servers. */
  partial_plan_publication_enabled?: boolean
  days: PlanDayResponse[]
}

export interface ExerciseResponse {
  canonical_exercise_id?: string | null
  adopted?: boolean
  id: string
  name: string
  name_en: string | null
  exercise_type: ExerciseType
  main_lift_family: LiftFamily | null
  is_competition_lift: boolean
  muscle_groups: MuscleGroup[]
  equipment: Equipment[]
  movement_pattern: MovementPattern[]
  competition_stance: string | null
  created_by_coach_id: string | null
  created_at: string
}

export type LiftFamily = 'squat' | 'bench' | 'deadlift'
export type ExerciseType = 'main_lift' | 'main_lift_variation' | 'accessory'
export type MuscleGroup =
  | 'adductor'
  | 'back'
  | 'biceps'
  | 'calf'
  | 'cardio'
  | 'chest'
  | 'core'
  | 'forearm'
  | 'glute'
  | 'grip'
  | 'hamstring'
  | 'hip'
  | 'hip_flexor'
  | 'mobility'
  | 'quad'
  | 'shoulder'
  | 'tibialis'
  | 'trap'
  | 'triceps'
export type Equipment =
  | 'band'
  | 'barbell'
  | 'bodyweight'
  | 'cable'
  | 'dumbbell'
  | 'kettlebell'
  | 'machine'
  | 'other'
  | 'specialty_bar'
export type MovementPattern =
  | 'squat'
  | 'hip_hinge'
  | 'horizontal_push'
  | 'vertical_push'
  | 'horizontal_pull'
  | 'vertical_pull'
  | 'warm_up'
  | 'other'

export interface CreateCustomExerciseBody {
  name: string
  name_en?: string | null
  // Backend rejects non-accessory without a family, and accessory with one.
  exercise_type: 'accessory' | 'main_lift_variation'
  main_lift_family: LiftFamily | null
  is_competition_lift: false
  muscle_groups: MuscleGroup[]
  equipment: Equipment[]
  movement_pattern: MovementPattern[]
}

// ---- request bodies ----
export interface CreatePlanBody {
  trainee_id: string
  name: string
  start_date: string // YYYY-MM-DD
  end_date: string
  plan_weeks: number
  /** Legacy-compatible derived weekday of start_date: 1=Monday … 7=Sunday. */
  anchor_weekday?: number | null
  source: 'coach'
  kind?: 'regular'
}
export interface CreatePlanExerciseBody {
  tempo?: Tempo | null
  row_key?: string
  target?: string
  exercise_id: string
  is_main_lift: boolean
  sort_order: number
  notes?: string | null
}
export interface CreatePlanSetBody extends SetReferenceFields {
  top_set_drop_kg?: number | null
  set_number: number
  target_reps: number
  target_reps_max?: number | null
  /** Legacy projection inputs are required only when `load_mode` is omitted. */
  intensity_mode?: IntensityModeWire
  target_value?: string
  load_mode?: LoadModeWire | null
  target_pct?: string | null
  pct_anchor?: PctAnchorRequestWire | null
  target_rpe?: string | null
  rir_target?: string | null
  rpe_low?: string | null
  rpe_high?: string | null
  weight_low?: string | null
  weight_high?: string | null
  target_weight?: string | null
  set_type: SetType
  rest_seconds?: number | null
  coach_note?: string | null
}

export interface BatchPlanSetBody extends SetReferenceFields {
  top_set_drop_kg?: number | null
  set_number: number
  target_reps: number
  target_reps_max: number | null
  intensity_mode?: IntensityModeWire
  target_value?: string
  load_mode?: LoadModeWire | null
  target_pct?: string | null
  pct_anchor?: PctAnchorRequestWire | null
  target_rpe?: string | null
  rir_target?: string | null
  rpe_low?: string | null
  rpe_high?: string | null
  weight_low?: string | null
  weight_high?: string | null
  target_weight?: string | null
  set_type: SetType
  rest_seconds: number | null
  coach_note: string | null
}
export interface BatchPlanExerciseBody {
  tempo?: Tempo | null
  row_key?: string
  target?: string
  exercise_id: string
  is_main_lift: boolean
  sort_order: number
  notes?: string | null
  sets: BatchPlanSetBody[]
}
export interface BatchPlanDayBody {
  warmup_overrides?: WarmupOverrides | null
  is_rest?: boolean
  reset_date?: boolean
  week_number: number
  day_of_week: number
  sort_order: number
  exercises: BatchPlanExerciseBody[]
}
export interface BatchPlanDaysBody {
  expected_updated_at?: string
  day_warmups?: { day_id: string; warmup_overrides: WarmupOverrides | null }[]
  day_types?: { day_id: string; is_rest: boolean }[]
  plan_patch?: {
    name?: string
    start_date?: string
    end_date?: string
    plan_weeks?: number
  }
  delete_day_ids: string[]
  upsert_days: BatchPlanDayBody[]
}

export interface ApiError {
  error: string
  issues?: { path: (string | number)[]; message: string }[]
}

/** Server-derived student progression, independent of the coach's open editor. */
export interface PlanHandoffResponse {
  current_plan_id: string | null
  plans: (PlanResponse & {
    completed_training_days: number
    total_training_days: number
    handoff_status: 'current' | 'upcoming' | 'past'
  })[]
}

/** Coach-owned prescriptions use calendar weekdays (Monday = 1). */
export interface TemplateSet extends SetReferenceFields {
  pct_anchor?: 'top_set' | null
  top_set_drop_kg?: number | null
  set_number: number
  target_reps: number
  target_reps_max: number | null
  set_type: SetType
  load_mode: 'pct' | 'rpe' | 'free_weight' | 'bodyweight' | null
  target_pct: number | null
  target_rpe: number | null
}
export interface TemplateExercise {
  tempo?: Tempo | null
  row_key?: string
  exercise_id: string
  sort_order: number
  is_main_lift: boolean
  target?: string
  needs_review: boolean
  sets: TemplateSet[]
}
export interface TemplateContent {
  weeks: { days: { day_of_week: number; exercises: TemplateExercise[] }[] }[]
}
export interface PlanTemplateSummary {
  id: string
  name: string
  weeks_count: number
  updated_at: string
  training_days: boolean[][]
}
export interface PlanTemplate extends Omit<PlanTemplateSummary, 'training_days'> {
  created_at: string
  content: TemplateContent
}

export interface TempoHistoryItem {
  exercise_id: string
  count: number
  phases: (string | null)[]
}

export type WarmupFamily = LiftFamily | 'all'
export interface WarmupOverrides {
  added: string[]
  removed: string[]
  order: string[] | null
}
export type WarmupItem = { kind: 'heading'; text: string } | {
  kind: 'exercise'; exercise_id: string; volume: string; note: string | null
}
export type SavedWarmupItem = WarmupItem & { name?: string; name_en?: string | null }
export interface WarmupTemplate {
  id: string
  name: string
  families: WarmupFamily[]
  content: { items: SavedWarmupItem[] }
  created_at: string
  updated_at: string
}
