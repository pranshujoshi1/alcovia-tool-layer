import mongoose from 'mongoose';

const { Schema, model, models } = mongoose;

const schemaOptions = { versionKey: false };
const subSchemaOptions = { _id: false };

const milestoneSchema = new Schema(
  {
    milestone_id: { type: String, required: true },
    title: { type: String, required: true },
    status: { type: String, required: true },
    due_date: { type: String, required: true },
  },
  subSchemaOptions
);

const goalSchema = new Schema(
  {
    goal_id: { type: String, required: true },
    title: { type: String, required: true },
    milestones: { type: [milestoneSchema], default: [] },
  },
  subSchemaOptions
);

const studentSchema = new Schema(
  {
    student_id: { type: String, required: true, unique: true, index: true },
    name: { type: String, required: true },
    grade: { type: Number, required: true },
    coach_id: { type: String, required: true, index: true },
    parent_ids: { type: [String], default: [] },
    status: { type: String, required: true },
    joined_on: { type: String, default: null },
  },
  schemaOptions
);

const parentSchema = new Schema(
  {
    parent_id: { type: String, required: true, unique: true, index: true },
    name: { type: String, required: true },
    student_ids: { type: [String], default: [], index: true },
  },
  schemaOptions
);

const coachSchema = new Schema(
  {
    coach_id: { type: String, required: true, unique: true, index: true },
    name: { type: String, required: true },
    student_ids: { type: [String], default: [], index: true },
  },
  schemaOptions
);

const roadmapSchema = new Schema(
  {
    student_id: { type: String, required: true, unique: true, index: true },
    updated_at: { type: String, required: true },
    goals: { type: [goalSchema], default: [] },
  },
  schemaOptions
);

const sessionSchema = new Schema(
  {
    session_id: { type: String, required: true, unique: true, index: true },
    student_id: { type: String, required: true, index: true },
    mentor_id: { type: String, required: true, index: true },
    mentor_name: { type: String, required: true },
    type: { type: String, required: true },
    start: { type: String, required: true },
    start_at: { type: Date, required: true, index: true },
    duration_min: { type: Number, required: true },
    status: { type: String, required: true },
    summary: { type: String, default: null },
  },
  schemaOptions
);

sessionSchema.index({ student_id: 1, start_at: 1 });
sessionSchema.index({ mentor_id: 1, start_at: 1 });

const progressLogSchema = new Schema(
  {
    log_id: { type: String, required: true, unique: true, index: true },
    student_id: { type: String, required: true, index: true },
    date: { type: String, required: true, index: true },
    text: { type: String, required: true },
    logged_by: { type: String, default: null },
  },
  schemaOptions
);

progressLogSchema.index({ student_id: 1, date: 1 });

const faqSchema = new Schema(
  {
    faq_id: { type: String, required: true, unique: true, index: true },
    question: { type: String, required: true },
    answer: { type: String, required: true },
    category: { type: String, required: true },
    updated_at: { type: String, required: true },
    audience: { type: String, required: true, index: true },
  },
  schemaOptions
);

export const Student = models.Student || model('Student', studentSchema);
export const Parent = models.Parent || model('Parent', parentSchema);
export const Coach = models.Coach || model('Coach', coachSchema);
export const Roadmap = models.Roadmap || model('Roadmap', roadmapSchema);
export const Session = models.Session || model('Session', sessionSchema);
export const ProgressLog = models.ProgressLog || model('ProgressLog', progressLogSchema);
export const Faq = models.Faq || model('Faq', faqSchema);
