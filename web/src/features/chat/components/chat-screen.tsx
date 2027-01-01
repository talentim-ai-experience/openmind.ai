import { ConversationMessageList } from '../../../components/shared/conversation-message-list';
import { Button } from '../../../components/system';
import { useConversation } from '../hooks/use-conversation';
import { useChallengeResponse } from '../hooks/use-challenge-response';
import { useTheme } from '../hooks/use-theme';
import { CHAT_COPY as COPY } from '../constants/copy';
import { AssistantMessageActions } from './assistant-message-actions';
import { ChatHeader } from './chat-header';
import { ConversationComposer } from './conversation-composer';
import { ThinkingIndicator } from './thinking-indicator';
import { Welcome } from './welcome';
import { useState } from 'react';
import { useArchiveThreadDialog } from '../../../components/shared/use-archive-thread-dialog';
export function ChatScreen() {
  const theme = useTheme();
  const [isConfirmingClear, setIsConfirmingClear] = useState(false);
  const dialogRef = useArchiveThreadDialog(isConfirmingClear);
  const chat = useConversation();
  const { composerRef, challenge } = useChallengeResponse(chat);
  const composerDisabled = chat.isPending || chat.sendError;
  const empty = chat.messages.length === 0;
  const handleClear = () => {
    if (chat.messages.length > 0) {
      setIsConfirmingClear(true);
    }
  };

  const confirmClear = () => {
    if (chat.isPending) {
      return;
    }

    chat.clear();
    setIsConfirmingClear(false);
  };

  const cancelClear = () => {
    setIsConfirmingClear(false);
  };
  const content = empty ? (
    <Welcome />
  ) : (
    <ConversationMessageList
      messages={chat.messages}
      pending={chat.isPending ? <ThinkingIndicator /> : null}
      renderMessageActions={(message) =>
        message.role === 'assistant' && (
          <AssistantMessageActions
            message={message}
            challengeDisabled={composerDisabled}
            onChallenge={challenge}
          />
        )
      }
    />
  );
  return (
    <main className="chat-screen" data-theme={theme.dark ? 'dark' : 'light'}>
      <ChatHeader
        onClear={handleClear}
        canClear={!empty && !chat.isPending}
        theme={theme}
      />
      {isConfirmingClear && (
        <dialog
          role="alertdialog"
          ref={dialogRef}
          aria-labelledby="clear-dialog-title"
          aria-describedby="clear-dialog-description"
          onCancel={(event) => {
            event.preventDefault();
            cancelClear();
          }}
          className="m-auto rounded-xl p-6 shadow-xl"
        >
          <h2 id="clear-dialog-title">{COPY.clearConfirmationTitle}</h2>

          <p id="clear-dialog-description">
            {COPY.clearConfirmationDescription}
          </p>

          <Button onClick={confirmClear} disabled={chat.isPending}>
            {COPY.confirm}
          </Button>

          <Button variant="ghost" onClick={cancelClear}>
            {COPY.cancel}
          </Button>
        </dialog>
      )}

      <section className={`chat-main ${empty ? 'chat-empty' : ''}`}>
        {content}
        <div className="composer-region">
          {chat.sendError && (
            <div className="chat-error" role="alert">
              <span>{COPY.error}</span>
              <Button variant="ghost" onClick={chat.retryMessage}>
                {COPY.retry}
              </Button>
            </div>
          )}
          {chat.full && (
            <p className="error" role="alert">
              {COPY.limit}
            </p>
          )}
          <ConversationComposer
            draft={chat.draft}
            disabled={composerDisabled}
            inputRef={composerRef}
            canSend={!chat.full}
            onChange={chat.setDraft}
            onSubmit={chat.submitMessage}
          />
          <p className="composer-note">{empty ? COPY.privacy : COPY.note}</p>
        </div>
      </section>
      {empty && <footer className="chat-footer">{COPY.note}</footer>}
    </main>
  );
}
