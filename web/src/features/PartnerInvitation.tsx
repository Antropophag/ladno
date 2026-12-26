import { useRef, useState } from 'react';
import { Button, TextInput } from '@mantine/core';
import { useMutation } from '@tanstack/react-query';
import { api, getError } from '../lib/api';

export default function PartnerInvitation() {
  const link = useRef<HTMLInputElement>(null);
  const [feedback, setFeedback] = useState('');
  const invite = useMutation({
    mutationFn: async () => {
      const { token } = await api<{ token: string }>('/invitations', { method: 'POST', body: '{}' });
      return `${location.origin}/join#token=${token}`;
    },
  });
  async function copy() {
    if (!invite.data) return;
    try {
      await navigator.clipboard.writeText(invite.data);
      setFeedback('Ссылка скопирована');
    } catch {
      link.current?.focus();
      link.current?.select();
      setFeedback('Скопируйте ссылку вручную из поля выше.');
    }
  }
  return (
    <div className="paper form">
      {invite.data ? (
        <>
          <TextInput ref={link} readOnly label="Ссылка действует 48 часов" value={invite.data} />
          <Button onClick={copy}>Скопировать ссылку</Button>
          {feedback && <div role="status">{feedback}</div>}
        </>
      ) : (
        <>
          <div className="meta">Отправьте партнёру одноразовую ссылку. Новая ссылка заменит предыдущую.</div>
          <Button onClick={() => invite.mutate()} loading={invite.isPending}>
            Создать приглашение
          </Button>
          {invite.isError && (
            <div role="alert" className="error">
              {getError(invite.error)}
            </div>
          )}
        </>
      )}
    </div>
  );
}
