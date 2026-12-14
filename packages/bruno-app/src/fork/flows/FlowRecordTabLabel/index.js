import React from 'react';
import { IconHistory, IconListCheck } from '@tabler/icons';

/** 002 §10's record tabs: a suite's results, and a run opened from its directory. */
const FlowRecordTabLabel = ({ type, tabName }) => {
  const Icon = type === 'flow-suite' ? IconListCheck : IconHistory;
  return (
    <>
      <Icon size={14} strokeWidth={1.5} className="special-tab-icon flex-shrink-0" />
      <span className="ml-1 tab-name">{tabName || (type === 'flow-suite' ? 'Suite' : 'Run')}</span>
    </>
  );
};

export default FlowRecordTabLabel;
