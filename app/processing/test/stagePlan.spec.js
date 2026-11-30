'use strict';

/* eslint-env jest */

const processing = require('../index');

const et2FlagForFlow = processing.et2FlagForFlow;
const proctortrackTaskList = processing.proctortrackTaskList;
const stagePlan = processing.stagePlan;

function session(overrides) {
  return Object.assign(
    {
      productType: 'proctortrack',
      proctoringLevel: 3,
      isOnboarding: false,
      isPractice: false,
      isWebcamNotRequired: false,
      isProcessRealTime: false,
      isFinalWindow: true,
      workflowNum: 0,
      isUsingEt2AppFlow: true,
      sessionFlowType: 'ET2_APP',
      isLivePluginRequired: false,
      isDmv: false,
      isVeripassIntegrated: false,
    },
    overrides
  );
}

function members(plan) {
  return plan.stages.map(function (stage) {
    return stage.member;
  });
}

function stageNamed(plan, member) {
  const found = plan.stages.filter(function (stage) {
    return stage.member === member;
  });
  if (found.length !== 1) {
    throw new Error('expected one ' + member + ' stage, found ' + found.length);
  }
  return found[0];
}

describe('proctortrackTaskList', function () {
  it('does not process a practice session that is not onboarding', function () {
    expect(
      proctortrackTaskList(session({ isPractice: true, proctoringLevel: 3 }))
    ).toEqual([]);
  });

  it('still lists onboarding work when the test is also practice', function () {
    expect(
      proctortrackTaskList(
        session({ isPractice: true, isOnboarding: true, proctoringLevel: 0 })
      )
    ).toEqual(['process_session']);
  });

  it('keeps onboarding on process_session, with the finalizer inside that task', function () {
    expect(
      proctortrackTaskList(session({ isOnboarding: true, proctoringLevel: 4 }))
    ).toEqual(['process_session']);
  });

  it('lists process_session only for levels 0 and 1', function () {
    expect(proctortrackTaskList(session({ proctoringLevel: 0 }))).toEqual([
      'process_session',
    ]);
    expect(proctortrackTaskList(session({ proctoringLevel: '1' }))).toEqual([
      'process_session',
    ]);
  });

  it('lists video and the finalizer for level 2, without audio or snapshots', function () {
    expect(proctortrackTaskList(session({ proctoringLevel: 2 }))).toEqual([
      'process_session',
      'get_incidents_from_video',
      'set_offline_tasks_to_completed',
    ]);
  });

  it.each([3, 4, 5, 6])(
    'lists the full level 3+ tasks for level %s',
    function (level) {
      expect(proctortrackTaskList(session({ proctoringLevel: level }))).toEqual(
        [
          'process_session',
          'get_incidents_from_video',
          'get_incidents_from_audio',
          'extract_monitoring_snapshots',
          'set_offline_tasks_to_completed',
        ]
      );
    }
  );

  it('uses process_offline_xml plus the finalizer when the webcam is not required', function () {
    expect(
      proctortrackTaskList(
        session({ isWebcamNotRequired: true, proctoringLevel: 3 })
      )
    ).toEqual(['process_offline_xml', 'set_offline_tasks_to_completed']);
  });

  it('drops the finalizer on a near-real-time window that is not the last one', function () {
    expect(
      proctortrackTaskList(
        session({
          isProcessRealTime: true,
          isFinalWindow: false,
          workflowNum: 1,
          proctoringLevel: 3,
        })
      )
    ).toEqual([
      'process_session',
      'get_incidents_from_video',
      'get_incidents_from_audio',
      'extract_monitoring_snapshots',
    ]);
  });

  it('keeps the finalizer on the final near-real-time window', function () {
    expect(
      proctortrackTaskList(
        session({
          isProcessRealTime: true,
          isFinalWindow: true,
          workflowNum: -1,
          proctoringLevel: 2,
        })
      )
    ).toEqual([
      'process_session',
      'get_incidents_from_video',
      'set_offline_tasks_to_completed',
    ]);
  });

  it('ignores is_veripass_integrated', function () {
    const without = proctortrackTaskList(
      session({ isVeripassIntegrated: false })
    );
    const withFlag = proctortrackTaskList(
      session({ isVeripassIntegrated: true })
    );
    expect(withFlag).toEqual(without);
  });

  it('does not add keystroke, process-log, head-pose, or screenshot tasks', function () {
    const listed = proctortrackTaskList(session({ proctoringLevel: 6 }));
    expect(listed).not.toEqual(
      expect.arrayContaining(['keystroke', 'process_log'])
    );
    expect(listed.join(' ')).not.toMatch(/head_pose|screenshot/);
  });

  it('refuses a product whose list is not characterized', function () {
    expect(function () {
      proctortrackTaskList(session({ productType: 'freshhire' }));
    }).toThrow(/Freshhire|freshhire|characterized/i);
  });
});

describe('et2FlagForFlow', function () {
  it('is true only for ET2_APP', function () {
    expect(et2FlagForFlow('ET2_APP')).toBe(true);
    expect(et2FlagForFlow('ET1_APP')).toBe(false);
    expect(et2FlagForFlow('QT_APP')).toBe(false);
    expect(et2FlagForFlow('PLUGIN')).toBe(false);
  });
});

describe('stagePlan', function () {
  it('matches the translation of proctortrackTaskList for every locked row', function () {
    const rows = [
      session({ isPractice: true }),
      session({ isPractice: true, isOnboarding: true, proctoringLevel: 0 }),
      session({ isOnboarding: true, proctoringLevel: 3 }),
      session({ proctoringLevel: 0 }),
      session({ proctoringLevel: 1 }),
      session({ proctoringLevel: 2 }),
      session({
        proctoringLevel: 4,
        isUsingEt2AppFlow: false,
        sessionFlowType: 'QT_APP',
      }),
      session({
        isWebcamNotRequired: true,
        proctoringLevel: 3,
        isUsingEt2AppFlow: false,
      }),
      session({
        isProcessRealTime: true,
        isFinalWindow: false,
        workflowNum: 2,
        proctoringLevel: 3,
      }),
      session({
        isProcessRealTime: true,
        isFinalWindow: true,
        workflowNum: -1,
        proctoringLevel: 3,
      }),
      session({ isDmv: true, proctoringLevel: 2 }),
    ];
    rows.forEach(function (row) {
      expect(stagePlan(row)).toEqual(
        stagePlan(row, { legacyTasks: proctortrackTaskList(row) })
      );
    });
  });

  it('short-circuits practice that is not onboarding, even if a list is passed', function () {
    const plan = stagePlan(session({ isPractice: true, proctoringLevel: 3 }), {
      legacyTasks: ['process_session', 'get_incidents_from_video'],
    });
    expect(plan.mode).toBe('short_circuit');
    expect(plan.shortCircuit).toBe('practice_not_onboarding');
    expect(plan.stages).toEqual([]);
    expect(plan.finalizer).toBe('none');
    expect(plan.dataIssueReprocessLimit).toBeNull();
  });

  it('moves the onboarding finalizer to one complete_session and skips computer vision', function () {
    const plan = stagePlan(session({ isOnboarding: true, proctoringLevel: 3 }));
    expect(members(plan)).toEqual(['process_session', 'complete_session']);
    expect(stageNamed(plan, 'process_session').callsFinalizer).toBe(false);
    expect(stageNamed(plan, 'process_session').runs).toBe(
      'process_json_offline'
    );
    expect(plan.finalizer).toBe('separate_task');
    expect(stageNamed(plan, 'complete_session')).toMatchObject({
      queue: 'session_finalize',
      runs: '_set_offline_tasks_to_completed',
      parallelGroup: null,
    });
  });

  it('does not add complete_session for non-onboarding level 0', function () {
    const plan = stagePlan(
      session({ proctoringLevel: 0, isUsingEt2AppFlow: true })
    );
    expect(members(plan)).toEqual(['process_session']);
    expect(stageNamed(plan, 'process_session').callsFinalizer).toBe(true);
    expect(plan.finalizer).toBe('inside_process_session');
  });

  it('keeps the level 0 finalizer inside even if the legacy list names it', function () {
    const plan = stagePlan(session({ proctoringLevel: 0 }), {
      legacyTasks: ['process_session', 'set_offline_tasks_to_completed'],
    });
    expect(members(plan)).toEqual(['process_session']);
    expect(stageNamed(plan, 'process_session').callsFinalizer).toBe(true);
  });

  it('gives level 1 one complete_session and no computer vision', function () {
    const plan = stagePlan(session({ proctoringLevel: '1' }));
    expect(members(plan)).toEqual(['process_session', 'complete_session']);
    expect(stageNamed(plan, 'process_session').callsFinalizer).toBe(false);
  });

  it('publishes video only for an offline level 2 session', function () {
    const plan = stagePlan(session({ proctoringLevel: 2 }));
    expect(members(plan)).toEqual([
      'process_session',
      'video',
      'complete_session',
    ]);
    expect(stageNamed(plan, 'video')).toMatchObject({
      queue: 'video_analysis',
      runs: 'get_incidents_from_video',
      parallelGroup: 'process_cv',
    });
    expect(
      plan.stages.some(function (stage) {
        return stage.member === 'audio' || stage.member === 'snapshots';
      })
    ).toBe(false);
  });

  it('runs video, audio, and snapshots in parallel after process_session for level 3+', function () {
    [3, 4, 5, 6].forEach(function (level) {
      const plan = stagePlan(session({ proctoringLevel: level }));
      expect(members(plan)).toEqual([
        'process_session',
        'video',
        'audio',
        'snapshots',
        'complete_session',
      ]);
      ['video', 'audio', 'snapshots'].forEach(function (member) {
        expect(stageNamed(plan, member).parallelGroup).toBe('process_cv');
      });
      expect(stageNamed(plan, 'process_session').parallelGroup).toBeNull();
      expect(stageNamed(plan, 'complete_session').parallelGroup).toBeNull();
      expect(stageNamed(plan, 'snapshots')).toMatchObject({
        queue: 'offline',
        runs: 'extract_monitoring_snapshots',
      });
      expect(stageNamed(plan, 'audio').queue).toBe('audio_analysis');
      expect(stageNamed(plan, 'process_session').runs).not.toBe(
        'extract_monitoring_snapshots'
      );
    });
  });

  it('keeps a level 5 plan free of an invented monitoring-video stage', function () {
    const plan = stagePlan(session({ proctoringLevel: 5 }));
    expect(members(plan)).toEqual([
      'process_session',
      'video',
      'audio',
      'snapshots',
      'complete_session',
    ]);
  });

  it('skips computer vision when the webcam is not required, then finalizes', function () {
    const plan = stagePlan(
      session({
        isWebcamNotRequired: true,
        proctoringLevel: 3,
        isUsingEt2AppFlow: false,
        sessionFlowType: 'ET1_APP',
      })
    );
    expect(members(plan)).toEqual(['process_session', 'complete_session']);
    expect(stageNamed(plan, 'process_session')).toMatchObject({
      runs: 'process_xml_offline',
      legacyTask: 'process_offline_xml',
      callsFinalizer: false,
      queue: 'session_media',
    });
  });

  it('orders a near-real-time window as snapshots, then video, then audio', function () {
    const plan = stagePlan(
      session({
        isProcessRealTime: true,
        isFinalWindow: false,
        workflowNum: 1,
        proctoringLevel: 3,
      })
    );
    expect(plan.mode).toBe('near_real_time');
    expect(members(plan)).toEqual([
      'process_session',
      'snapshots',
      'video',
      'audio',
    ]);
    plan.stages.forEach(function (stage) {
      expect(stage.parallelGroup).toBeNull();
    });
    expect(plan.finalizer).toBe('not_this_window');
    expect(plan.chunkStart).toBe(10);
    expect(plan.workflowNum).toBe(1);
    expect(stageNamed(plan, 'process_session').callsFinalizer).toBe(false);
  });

  it('adds complete_session only on the final near-real-time window', function () {
    const plan = stagePlan(
      session({
        isProcessRealTime: true,
        isFinalWindow: true,
        workflowNum: -1,
        proctoringLevel: 3,
      })
    );
    expect(members(plan)).toEqual([
      'process_session',
      'snapshots',
      'video',
      'audio',
      'complete_session',
    ]);
    expect(plan.chunkStart).toBeNull();
    expect(plan.isFinalWindow).toBe(true);
    expect(plan.finalizer).toBe('separate_task');
  });

  it('runs video only, after extraction, on a level 2 near-real-time window', function () {
    const openWindow = stagePlan(
      session({
        isProcessRealTime: true,
        isFinalWindow: false,
        workflowNum: 0,
        proctoringLevel: 2,
      })
    );
    expect(members(openWindow)).toEqual(['process_session', 'video']);
    expect(openWindow.chunkStart).toBe(0);

    const finalWindow = stagePlan(
      session({
        isProcessRealTime: true,
        isFinalWindow: true,
        workflowNum: 4,
        proctoringLevel: 2,
      })
    );
    expect(members(finalWindow)).toEqual([
      'process_session',
      'video',
      'complete_session',
    ]);
    expect(finalWindow.chunkStart).toBe(40);
  });

  it('does not finalize inside an intermediate level 0 near-real-time window', function () {
    const plan = stagePlan(
      session({
        proctoringLevel: 0,
        isProcessRealTime: true,
        isFinalWindow: false,
        workflowNum: 0,
      })
    );
    expect(members(plan)).toEqual(['process_session']);
    expect(stageNamed(plan, 'process_session').callsFinalizer).toBe(false);
    expect(plan.finalizer).toBe('not_this_window');
  });

  it('selects the extractor from the ET2 flag, not from the flow type alone', function () {
    const flagged = stagePlan(
      session({
        proctoringLevel: 1,
        isUsingEt2AppFlow: true,
        sessionFlowType: 'ET1_APP',
      })
    );
    const cleared = stagePlan(
      session({
        proctoringLevel: 1,
        isUsingEt2AppFlow: false,
        sessionFlowType: 'ET2_APP',
      })
    );
    expect(stageNamed(flagged, 'process_session').runs).toBe(
      'process_json_offline'
    );
    expect(stageNamed(cleared, 'process_session').runs).toBe(
      'process_xml_offline'
    );
    expect(members(flagged)).toEqual(members(cleared));
  });

  it('uses the XML extractor for QT and marks plugin sessions for live streams', function () {
    const qt = stagePlan(
      session({
        proctoringLevel: 3,
        isUsingEt2AppFlow: et2FlagForFlow('QT_APP'),
        sessionFlowType: 'QT_APP',
      })
    );
    const plugin = stagePlan(
      session({
        proctoringLevel: 3,
        isUsingEt2AppFlow: et2FlagForFlow('PLUGIN'),
        sessionFlowType: 'PLUGIN',
      })
    );
    expect(stageNamed(qt, 'process_session').runs).toBe('process_xml_offline');
    expect(stageNamed(qt, 'process_session').includesLiveStreams).toBe(false);
    expect(stageNamed(plugin, 'process_session').includesLiveStreams).toBe(
      true
    );
    expect(stageNamed(plugin, 'process_session').runs).toBe(
      'process_xml_offline'
    );
    expect(members(qt)).toEqual(members(plugin));
  });

  it('marks live streams when is_live_plugin_required is set', function () {
    const plan = stagePlan(
      session({ proctoringLevel: 2, isLivePluginRequired: true })
    );
    expect(stageNamed(plan, 'process_session').includesLiveStreams).toBe(true);
  });

  it('does not change the member list for a DMV session of the same level', function () {
    const plain = stagePlan(session({ proctoringLevel: 2 }));
    const dmv = stagePlan(session({ proctoringLevel: 2, isDmv: true }));
    const hosted = stagePlan(
      session({ proctoringLevel: 2, hostedType: 'dmv_uat_hosted' })
    );
    expect(members(dmv)).toEqual(members(plain));
    expect(members(hosted)).toEqual(members(plain));
    expect(plain.dataIssueReprocessLimit).toBe(2);
    expect(dmv.dataIssueReprocessLimit).toBe(3);
    expect(hosted.dataIssueReprocessLimit).toBe(3);
  });

  it('ignores is_veripass_integrated when building the plan', function () {
    expect(stagePlan(session({ isVeripassIntegrated: true }))).toEqual(
      stagePlan(session({ isVeripassIntegrated: false }))
    );
  });

  it('stores a non-near-real-time session at workflow 0', function () {
    const plan = stagePlan(session({ proctoringLevel: 3, workflowNum: 4 }));
    expect(plan.mode).toBe('offline');
    expect(plan.workflowNum).toBe(0);
    expect(plan.chunkStart).toBeNull();
    expect(plan.isFinalWindow).toBe(true);
    expect(plan.nrtpChunkSize).toBe(10);
  });

  it('keeps extra product tasks beside the group, not inside process_session', function () {
    const plan = stagePlan(
      session({
        productType: 'freshhire',
        proctoringLevel: 3,
        isUsingEt2AppFlow: false,
      }),
      {
        legacyTasks: [
          'process_session',
          'get_incidents_from_video',
          'get_incidents_from_audio',
          'extract_monitoring_snapshots',
          'keystroke',
          'process_log',
          'set_offline_tasks_to_completed',
        ],
      }
    );
    expect(members(plan)).toEqual([
      'process_session',
      'video',
      'audio',
      'snapshots',
      'keystroke',
      'process_log',
      'complete_session',
    ]);
    expect(stageNamed(plan, 'keystroke')).toMatchObject({
      parallelGroup: 'process_cv',
      queue: null,
      runs: 'keystroke',
    });
    expect(stageNamed(plan, 'process_log').parallelGroup).toBe('process_cv');
    expect(stageNamed(plan, 'process_session').runs).toBe(
      'process_xml_offline'
    );
  });

  it('runs extra product tasks after audio inside a near-real-time window', function () {
    const plan = stagePlan(
      session({
        productType: 'remotedesk',
        proctoringLevel: 3,
        isProcessRealTime: true,
        isFinalWindow: false,
        workflowNum: 2,
      }),
      {
        legacyTasks: [
          'process_session',
          'extract_monitoring_snapshots',
          'get_incidents_from_video',
          'keystroke',
        ],
      }
    );
    expect(members(plan)).toEqual([
      'process_session',
      'snapshots',
      'video',
      'keystroke',
    ]);
    plan.stages.forEach(function (stage) {
      expect(stage.parallelGroup).toBeNull();
    });
  });

  it('refuses an uncharacterized product when no legacy list is passed', function () {
    expect(function () {
      stagePlan(session({ productType: 'proctorcall' }));
    }).toThrow(/proctorcall/);
  });

  it('refuses head-pose and any other task that is not on the live map', function () {
    expect(function () {
      stagePlan(session({ proctoringLevel: 3 }), {
        legacyTasks: ['process_session', 'head_pose'],
      });
    }).toThrow(/head_pose/);
  });

  it('refuses a duplicate member', function () {
    expect(function () {
      stagePlan(session({ proctoringLevel: 3 }), {
        legacyTasks: ['process_session', 'process_offline_xml'],
      });
    }).toThrow(/Duplicate stage member/);
  });

  it('requires the final-window flag and a workflow number for near-real-time', function () {
    expect(function () {
      stagePlan(
        session({
          isProcessRealTime: true,
          isFinalWindow: undefined,
          workflowNum: 0,
        })
      );
    }).toThrow(/isFinalWindow/);
    expect(function () {
      stagePlan(
        session({
          isProcessRealTime: true,
          isFinalWindow: true,
          workflowNum: undefined,
        })
      );
    }).toThrow(/workflowNum/);
  });
});
