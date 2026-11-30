'use strict';

/**
 * Package 1 design lock: turn today's task list into v2 stages.
 *
 * Offline level 3+ publishes video, audio, and snapshots together after
 * process_session. A near-real-time window does not use that group. Snapshots
 * are their own step and run before video, then audio. They are never inside
 * process_session.
 *
 * Non-onboarding level 0 keeps the finalizer inside process_session. The
 * implementation plan leaves a separate complete_session for that case out of
 * scope. Onboarding and level 1 move the same finalizer to one complete_session.
 */

const taskList = require('./proctortrackTaskList');

const QUEUE = {
  process_session: 'session_media',
  video: 'video_analysis',
  audio: 'audio_analysis',
  snapshots: 'offline',
  keystroke: null,
  process_log: null,
  complete_session: 'session_finalize',
};

const MEMBER_BY_LEGACY = {
  process_session: 'process_session',
  process_offline_xml: 'process_session',
  get_incidents_from_video: 'video',
  get_incidents_from_audio: 'audio',
  extract_monitoring_snapshots: 'snapshots',
  set_offline_tasks_to_completed: 'complete_session',
  keystroke: 'keystroke',
  process_log: 'process_log',
};

const OFFLINE_GROUP_ORDER = [
  'video',
  'audio',
  'snapshots',
  'keystroke',
  'process_log',
];
const NEAR_REAL_TIME_ORDER = [
  'snapshots',
  'video',
  'audio',
  'keystroke',
  'process_log',
];

function fail(message) {
  const error = new Error(message);
  error.code = 'STAGE_PLAN';
  throw error;
}

function hasOwn(object, key) {
  return Object.prototype.hasOwnProperty.call(object, key);
}

function levelOrNull(session) {
  if (
    session.proctoringLevel === undefined ||
    session.proctoringLevel === null ||
    session.proctoringLevel === ''
  ) {
    return null;
  }
  return taskList.levelOf(session);
}

function extractorFor(session) {
  if (session.isUsingEt2AppFlow === true) {
    return 'process_json_offline';
  }
  return 'process_xml_offline';
}

function includesLiveStreams(session) {
  return (
    session.sessionFlowType === 'PLUGIN' ||
    session.isLivePluginRequired === true
  );
}

/**
 * Level 0 sessions that are not onboarding and not webcam-off finalize from
 * inside process_session today. Do not add complete_session for them.
 */
function finalizerStaysInside(session) {
  if (session.isOnboarding === true) {
    return false;
  }
  if (session.isWebcamNotRequired === true) {
    return false;
  }
  if (session.isPractice === true) {
    return false;
  }
  return levelOrNull(session) === 0;
}

function shouldEmitComplete(session, legacyHasFinalizer) {
  if (finalizerStaysInside(session)) {
    return false;
  }
  if (session.isOnboarding === true || session.isWebcamNotRequired === true) {
    return true;
  }
  const level = levelOrNull(session);
  if (level !== null && level >= 1) {
    return true;
  }
  return legacyHasFinalizer;
}

function workflowNumOf(session) {
  if (session.isProcessRealTime !== true) {
    return 0;
  }
  if (
    typeof session.workflowNum !== 'number' ||
    !isFinite(session.workflowNum)
  ) {
    fail('workflowNum is required for a near-real-time session');
  }
  return session.workflowNum;
}

function chunkStartOf(session) {
  if (session.isProcessRealTime !== true) {
    return null;
  }
  const workflowNum = workflowNumOf(session);
  // workflow_num -1 is the final-window sentinel, not a chunk index.
  if (workflowNum < 0) {
    return null;
  }
  return workflowNum * taskList.NRTP_MIN_NUM_CHUNKS;
}

function indexLegacyTasks(legacyTasks) {
  if (!Array.isArray(legacyTasks)) {
    fail('legacyTasks must be an array');
  }
  const byMember = {};
  legacyTasks.forEach(function (task) {
    if (!hasOwn(MEMBER_BY_LEGACY, task)) {
      fail(
        'Unknown legacy task "' +
          task +
          '". Head-pose and screenshot-incident tasks are not scheduled.'
      );
    }
    const member = MEMBER_BY_LEGACY[task];
    if (byMember[member]) {
      fail('Duplicate stage member "' + member + '"');
    }
    byMember[member] = task;
  });
  return byMember;
}

function runsFor(member, legacyTask, session) {
  if (member === 'process_session') {
    return extractorFor(session);
  }
  if (member === 'complete_session') {
    return '_set_offline_tasks_to_completed';
  }
  return legacyTask;
}

function pushStage(stages, member, legacyTask, session, parallelGroup) {
  const stage = {
    member: member,
    queue: QUEUE[member],
    runs: runsFor(member, legacyTask, session),
    legacyTask: legacyTask,
    parallelGroup: parallelGroup,
    publishOrder: stages.length,
  };
  if (member === 'process_session') {
    stage.callsFinalizer = false;
    stage.includesLiveStreams = includesLiveStreams(session);
  }
  stages.push(stage);
  return stage;
}

function emptyPlan(session, shortCircuit) {
  return {
    productType: session.productType,
    mode: 'short_circuit',
    shortCircuit: shortCircuit,
    workflowNum: 0,
    isFinalWindow: true,
    chunkStart: null,
    nrtpChunkSize: taskList.NRTP_MIN_NUM_CHUNKS,
    finalizer: 'none',
    dataIssueReprocessLimit: null,
    stages: [],
  };
}

function translate(session, legacyTasks) {
  const byMember = indexLegacyTasks(legacyTasks);
  if (!byMember.process_session) {
    fail('task list is missing process_session');
  }

  const nearRealTime = session.isProcessRealTime === true;
  if (nearRealTime && typeof session.isFinalWindow !== 'boolean') {
    fail('isFinalWindow is required for a near-real-time session');
  }
  const deferFinalizer = nearRealTime && session.isFinalWindow !== true;
  const staysInside = finalizerStaysInside(session);
  const emitComplete =
    !deferFinalizer && shouldEmitComplete(session, !!byMember.complete_session);

  const stages = [];
  const processSession = pushStage(
    stages,
    'process_session',
    byMember.process_session,
    session,
    null
  );
  processSession.callsFinalizer = staysInside && !deferFinalizer;

  const order = nearRealTime ? NEAR_REAL_TIME_ORDER : OFFLINE_GROUP_ORDER;
  order.forEach(function (member) {
    if (!byMember[member]) {
      return;
    }
    pushStage(
      stages,
      member,
      byMember[member],
      session,
      nearRealTime ? null : 'process_cv'
    );
  });

  if (emitComplete) {
    pushStage(
      stages,
      'complete_session',
      byMember.complete_session || taskList.FINALIZER,
      session,
      null
    );
  }

  let finalizer;
  if (deferFinalizer) {
    finalizer = 'not_this_window';
  } else if (staysInside) {
    finalizer = 'inside_process_session';
  } else if (emitComplete) {
    finalizer = 'separate_task';
  } else {
    finalizer = 'none';
  }

  return {
    productType: session.productType,
    mode: nearRealTime ? 'near_real_time' : 'offline',
    shortCircuit: null,
    workflowNum: workflowNumOf(session),
    isFinalWindow: nearRealTime ? session.isFinalWindow : true,
    chunkStart: chunkStartOf(session),
    nrtpChunkSize: taskList.NRTP_MIN_NUM_CHUNKS,
    finalizer: finalizer,
    dataIssueReprocessLimit: taskList.isDmvSession(session) ? 3 : 2,
    stages: stages,
  };
}

/**
 * @param {object} session
 * @param {{legacyTasks?: string[]}} [options]
 *        Pass legacyTasks for a product whose list is not characterized here.
 */
function stagePlan(session, options) {
  if (!session || typeof session !== 'object') {
    fail('session is required');
  }
  if (session.isPractice === true && session.isOnboarding !== true) {
    return emptyPlan(session, 'practice_not_onboarding');
  }

  let legacyTasks;
  if (options && options.legacyTasks) {
    legacyTasks = options.legacyTasks.slice();
  } else if (session.productType === 'proctortrack') {
    legacyTasks = taskList.proctortrackTaskList(session);
  } else {
    fail(
      'No task list is characterized for ' +
        session.productType +
        '. Pass legacyTasks, or leave the session on Cassandra.'
    );
  }
  return translate(session, legacyTasks);
}

module.exports = {
  MEMBER_BY_LEGACY: MEMBER_BY_LEGACY,
  QUEUE: QUEUE,
  stagePlan: stagePlan,
};
