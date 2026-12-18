import { formatTime, type CheckResult, type Explanation, type Language } from '@fogahead/shared';
import { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { explain } from '../api';
import { T } from '../theme';
import { errorText } from '../trip';
import { Button } from './Button';
import { Choice } from './Choice';

export const LANGUAGES: { value: Language; label: string }[] = [{ value: 'en', label: 'English' }, { value: 'hi', label: 'हिन्दी' }];

/** The answer in a sentence or two. It only explains: every number and the best time come from the check. */
export function Explain({ result }: { result: CheckResult }) {
  const [language, setLanguage] = useState<Language>('en');
  const [answers, setAnswers] = useState<Partial<Record<Language, Explanation | string>>>({}); // a string is an error
  const answer = answers[language];

  useEffect(() => {
    if (answer !== undefined) return;
    const put = (a: Explanation | string) => setAnswers((all) => ({ ...all, [language]: a }));
    explain(result, language).then(put, (e) => put(errorText(e)));
  }, [result, language, answer]);

  return (
    <View style={styles.section}>
      <Text style={T.heading} accessibilityRole="header">In plain words</Text>
      <Choice label="Language of the explanation" value={language} onChange={setLanguage} options={LANGUAGES} />
      <View accessibilityLiveRegion="polite" style={styles.section}>
        {answer === undefined ? (
          <Text style={T.body}>Writing the explanation</Text>
        ) : typeof answer === 'string' ? (
          <>
            <Text style={T.body}>No explanation. {answer}</Text>
            <Button quiet label="Try again" name="Try the explanation again" onPress={() => setAnswers({ ...answers, [language]: undefined })} />
          </>
        ) : (
          <>
            <Text style={T.body} accessibilityLanguage={answer.language}>{answer.text}</Text>
            <Text style={T.small}>
              {answer.source === 'bedrock' ? 'Written by AI' : 'Standard text'}, from the check for leaving at {formatTime(result.depart)}.
            </Text>
          </>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({ section: { gap: 10 } });
