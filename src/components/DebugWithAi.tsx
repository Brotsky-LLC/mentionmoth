'use client';

import { useId, useMemo, useRef, useState } from 'react';
import { Copy, Sparkles } from 'lucide-react';
import {
  Dialog, DialogClose, DialogDescription, DialogFooter, DialogHeader, DialogPanel,
  DialogPopup, DialogTitle, DialogTrigger,
} from '@coss/ui/components/dialog';
import { buildAnswerDebugPrompt, starterForMention, type MentionStatus } from '../lib/answerDebugPrompt';
import { Button, Textarea, ToastProvider, useToast } from './ui';

type DebugProps = { project: string; question: string; answer: string; status: MentionStatus; website?: string; className?: string };

export function SharedAnswerDebug(props: DebugProps) {
  return <ToastProvider><DebugWithAi {...props} /></ToastProvider>;
}

export function DebugWithAi({ project, question, answer, status, website, className = 'mb-3' }: DebugProps) {
  const [instruction, setInstruction] = useState(() => starterForMention(status));
  const [copyFailed, setCopyFailed] = useState(false);
  const instructionId = useId();
  const previewId = useId();
  const preview = useRef<HTMLTextAreaElement>(null);
  const toast = useToast();
  const prompt = useMemo(() => buildAnswerDebugPrompt({ instruction, project, question, answer, website }), [instruction, project, question, answer, website]);
  const copyPrompt = async () => {
    try {
      await navigator.clipboard.writeText(prompt);
      setCopyFailed(false);
      toast({ title: 'Debug prompt copied' });
    } catch {
      setCopyFailed(true);
      preview.current?.focus();
      preview.current?.select();
    }
  };

  return (
    <div className={`print:hidden ${className}`}>
      <Dialog onOpenChange={(open) => {
        if (open) setInstruction(starterForMention(status));
        setCopyFailed(false);
      }}>
        <DialogTrigger render={<Button size="sm" variant="ai" className="max-sm:min-h-11" icon={<Sparkles className="size-3.5" />} />}>
          Debug with AI
        </DialogTrigger>
        <DialogPopup className="sm:max-w-2xl">
          <DialogHeader className="pe-12">
            <DialogTitle>Debug with AI</DialogTitle>
            <DialogDescription>
              Edit your instructions, then copy the prompt into an assistant of your choice. Review the question and answer before sharing. MentionMoth doesn’t send them anywhere.
            </DialogDescription>
          </DialogHeader>
          <DialogPanel>
            <div className="flex flex-col gap-4">
              <div className="grid gap-1.5">
                <label htmlFor={instructionId} className="text-sm font-semibold">Your instructions</label>
                <Textarea id={instructionId} value={instruction} onChange={(event) => setInstruction(event.target.value)}
                  className="[&_textarea]:h-32 [&_textarea]:resize-y [&_textarea]:[field-sizing:fixed]" />
              </div>
              <div className="grid gap-1.5">
                <label htmlFor={previewId} className="text-sm font-semibold">Prompt preview</label>
                <textarea id={previewId} ref={preview} rows={7} readOnly spellCheck={false} value={prompt}
                  className="block w-full min-w-0 resize-y rounded-lg border bg-muted/45 p-3 font-mono text-xs leading-relaxed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring" />
                {copyFailed && <p role="status" className="text-sm text-muted-foreground">Clipboard access is unavailable. The preview is selected so you can copy it manually.</p>}
              </div>
            </div>
          </DialogPanel>
          <DialogFooter>
            <DialogClose render={<Button variant="ghost" />}>Done</DialogClose>
            <Button variant="primary" disabled={!instruction.trim()} onClick={copyPrompt} icon={<Copy className="size-4" />}>Copy prompt</Button>
          </DialogFooter>
        </DialogPopup>
      </Dialog>
    </div>
  );
}
