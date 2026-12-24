import 'expo-sqlite/localStorage/install';
import {createAirgap, type Answer} from 'airgap-core';
import * as Network from 'expo-network';
import {useEffect, useState} from 'react';
import {Button, ScrollView, StyleSheet, Text, TextInput, View} from 'react-native';

let online = true;

const airgap = createAirgap({
  company: 'Example Shop',
  phone: '555-0100',
  records: [
    {
      id: 'returns',
      title: 'Returns',
      content: 'Return an item within 30 days with the receipt.',
      keywords: ['refund'],
    },
    {id: 'delivery', title: 'Delivery', content: 'Delivery takes 2 days and costs $5.'},
  ],
  actions: [{id: 'cancel-order', label: 'Cancel an order', keywords: ['cancel my order']}],
  // Replace this with a call to your own server.
  send: async ({text}) => `We received: ${text}`,
  isOnline: () => online,
  storage: localStorage,
});

export default function App() {
  const [question, setQuestion] = useState('');
  const [answer, setAnswer] = useState<Answer>();
  const [waiting, setWaiting] = useState(airgap.outbox().length);
  const [sent, setSent] = useState<string[]>([]);

  const ask = async (text: string) => {
    setQuestion('');
    setAnswer(await airgap.ask(text));
    setWaiting(airgap.outbox().length);
  };

  const network = Network.useNetworkState();
  useEffect(() => {
    online = network.isInternetReachable !== false;
    if (!online) return;
    airgap.sendOutbox().then(results => {
      setSent(results.map(({reply}) => reply));
      setWaiting(airgap.outbox().length);
    });
  }, [network.isInternetReachable]);

  return (
    <ScrollView contentContainerStyle={styles.screen}>
      <TextInput
        style={styles.input}
        value={question}
        onChangeText={setQuestion}
        onSubmitEditing={() => ask(question)}
        placeholder="Ask a question"
      />
      <Button title="Ask" onPress={() => ask(question)} />
      {answer && <Text style={styles.answer}>{answer.text}</Text>}
      <View style={styles.replies}>
        {answer?.replies.map(reply => (
          <Button key={reply} title={reply} onPress={() => ask(reply)} />
        ))}
      </View>
      {waiting > 0 && <Text>Requests that wait: {waiting}</Text>}
      {sent.map(reply => (
        <Text key={reply}>Back online. {reply}</Text>
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: {gap: 16, padding: 24, paddingTop: 80},
  input: {borderColor: '#667085', borderRadius: 8, borderWidth: 1, fontSize: 16, padding: 12},
  answer: {fontSize: 16, lineHeight: 24},
  replies: {flexDirection: 'row', gap: 12},
});
