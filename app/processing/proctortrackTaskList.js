'use strict';

/**
 * Today's Proctortrack task list, before the v2 stage translation.
 *
 * This is the characterization of get_task_list_for_proctortrack that package 1
 * locks. The verificient source is not in this repository, so the list is the
 * one the session-processing spec describes for the live Proctortrack matrix.
 * is_veripass_integrated is intentionally unread. Head-pose and
 * screenshot-incident tasks are not on this list.
 *
 * Near-real-time windows use the same members. The finalizer is only on the
 * final window, matching complete_session running once at the end.
 */

const FINALIZER = 'set_offline_tasks_to_completed';
const PROCESS_SESSION = 'process_session';
const PROCESS_OFFLINE_XML = 'process_offline_xml';
const VIDEO = 'get_incidents_from_video';
const AUDIO = 'get_incidents_from_audio';
const SNAPSHOTS = 'extract_monitoring_snapshots';

const NRTP_MIN_NUM_CHUNKS = 10;

const DMV_HOSTED = {
  DMV_hosted: true,
  dmv_st_hosted: true,
  dmv_uat_hosted: true,
};

function fail(message) {
  const error = new Error(message);
  error.code = 'TASK_LIST';
  throw error;
}

function requireSession(session) {
  if (!session || typeof session !== 'object') {
    fail('session is required');
  }
  if (session.productType !== 'proctortrack') {
    fail(
      'proctortrackTaskList only characterizes Proctortrack. ' +
        session.productType +
        ' keeps its current list until that segment is approved.'
    );
  }
}

function levelOf(session) {
  const level = Number(session.proctoringLevel);
  if (
    !isFinite(level) ||
    Math.floor(level) !== level ||
    level < 0 ||
    level > 6
  ) {
    fail('proctoringLevel must be an integer from 0 to 6');
  }
  return level;
}

function isNearRealTime(session) {
  return session.isProcessRealTime === true;
}

function isFinalWindow(session) {
  if (!isNearRealTime(session)) {
    return true;
  }
  if (typeof session.isFinalWindow !== 'boolean') {
    fail('isFinalWindow is required for a near-real-time session');
  }
  return session.isFinalWindow;
}

/**
 * The view sets is_using_et_2pt0_app_flow true only for ET2_APP.
 * Every other session_flow_type forces it false.
 */
function et2FlagForFlow(sessionFlowType) {
  return sessionFlowType === 'ET2_APP';
}

function isDmvSession(session) {
  if (session.isDmv === true) {
    return true;
  }
  return DMV_HOSTED[session.hostedType] === true;
}

/**
 * @param {object} session
 * @returns {string[]} Celery task names issued today, in list order.
 */
function proctortrackTaskList(session) {
  requireSession(session);
  if (session.isPractice === true && session.isOnboarding !== true) {
    return [];
  }

  let tasks;
  if (session.isOnboarding === true) {
    // process_session calls the finalizer itself today.
    tasks = [PROCESS_SESSION];
  } else if (session.isWebcamNotRequired === true) {
    tasks = [PROCESS_OFFLINE_XML, FINALIZER];
  } else {
    const level = levelOf(session);
    if (level === 0 || level === 1) {
      tasks = [PROCESS_SESSION];
    } else if (level === 2) {
      tasks = [PROCESS_SESSION, VIDEO, FINALIZER];
    } else {
      tasks = [PROCESS_SESSION, VIDEO, AUDIO, SNAPSHOTS, FINALIZER];
    }
  }

  if (isNearRealTime(session) && !isFinalWindow(session)) {
    return tasks.filter(function (task) {
      return task !== FINALIZER;
    });
  }
  return tasks.slice();
}

module.exports = {
  AUDIO: AUDIO,
  DMV_HOSTED: DMV_HOSTED,
  FINALIZER: FINALIZER,
  NRTP_MIN_NUM_CHUNKS: NRTP_MIN_NUM_CHUNKS,
  PROCESS_OFFLINE_XML: PROCESS_OFFLINE_XML,
  PROCESS_SESSION: PROCESS_SESSION,
  SNAPSHOTS: SNAPSHOTS,
  VIDEO: VIDEO,
  et2FlagForFlow: et2FlagForFlow,
  isDmvSession: isDmvSession,
  isFinalWindow: isFinalWindow,
  levelOf: levelOf,
  proctortrackTaskList: proctortrackTaskList,
};
