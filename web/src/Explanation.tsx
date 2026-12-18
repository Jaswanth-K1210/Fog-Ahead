import type { CheckResult, Explanation as Answer, Language } from '@fogahead/shared';
import { useEffect, useState } from 'react';
import { explain } from './api';
import { useCall } from './useCall';

interface Props { result: CheckResult; language: Language; onLanguage: (language: Language) => void }

/** The answer in one or two sentences. The rules have already decided; this only words it. */
export default function Explanation({ result, language, onLanguage }: Props) {
  const [answers, setAnswers] = useState<Partial<Record<Language, Answer>>>({});
  const { state, run } = useCall();
  const answer = answers[language];

  async function load() {
    const got = await run(() => explain(result, language));
    if (got) setAnswers((old) => ({ ...old, [language]: got.data }));
  }
  // Only a new language asks again. A new result gets a new component.
  useEffect(() => { if (!answer) void load(); }, [language]);

  return (
    <section className="explanation" aria-labelledby="explanation-title" data-testid="explanation">
      <div className="explanation-head">
        <h3 id="explanation-title">In plain words</h3>
        <fieldset className="switch">
          <legend className="hidden">Language of the explanation</legend>
          <label lang="en"><input type="radio" name="explain-language" checked={language === 'en'} onChange={() => onLanguage('en')} />English</label>
          <label lang="hi"><input type="radio" name="explain-language" checked={language === 'hi'} onChange={() => onLanguage('hi')} />हिन्दी</label>
        </fieldset>
      </div>
      <div role="status">
        {answer ? (
          <>
            <p className="words" lang={answer.language}>{answer.text}</p>
            <p className="source">
              {answer.source === 'bedrock'
                ? 'Worded by AI (Amazon Bedrock). The times and distances come from fixed rules, not from the AI.'
                : 'Standard wording, because the AI explanation is not available now. The times and distances are the same.'}
            </p>
          </>
        ) : state.is === 'failed' ? (
          <p>No explanation: {state.error.message} The answer above does not depend on it.</p>
        ) : (
          <p>{state.is === 'loading' && state.slow ? 'Still writing the explanation. The answer above is complete.' : 'Writing the explanation.'}</p>
        )}
      </div>
      {!answer && state.is === 'failed' && state.error.code !== 'no_server' && (
        <button type="button" className="quiet" onClick={load}>Try the explanation again</button>
      )}
    </section>
  );
}
