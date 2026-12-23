import { CloudOffIcon } from '../../components/icons.tsx';
import { useAppData } from '../../data.tsx';
import { go } from '../../nav.ts';
import { useShell } from '../../shell.tsx';
import { connectionNotice } from './connection.ts';

export function ConnectionNotice() {
  const { status } = useAppData();
  const text = connectionNotice(status, useShell().now);
  if (!text) return null;
  return (
    <button className="offline-pill" onClick={() => go('settings')}>
      <CloudOffIcon size={18} />
      {text}
    </button>
  );
}
