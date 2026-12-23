import {
  feedbackCount,
  formatRunFeedback,
  formatRunFeedbackCounts,
} from '../ui/runFeedback.js';

/** Browser-safe shared helpers; no Node or runtime imports are emitted. */
export const GUI_RUN_FEEDBACK_CLIENT_SCRIPT = [
  feedbackCount.toString(),
  formatRunFeedbackCounts.toString(),
  formatRunFeedback.toString(),
].join('\n');
