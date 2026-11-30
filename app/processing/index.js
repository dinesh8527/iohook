'use strict';

const stagePlan = require('./stagePlan');
const taskList = require('./proctortrackTaskList');

module.exports = {
  MEMBER_BY_LEGACY: stagePlan.MEMBER_BY_LEGACY,
  NRTP_MIN_NUM_CHUNKS: taskList.NRTP_MIN_NUM_CHUNKS,
  QUEUE: stagePlan.QUEUE,
  et2FlagForFlow: taskList.et2FlagForFlow,
  proctortrackTaskList: taskList.proctortrackTaskList,
  stagePlan: stagePlan.stagePlan,
};
