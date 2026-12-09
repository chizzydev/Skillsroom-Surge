import { StyleSheet, Text, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'

export function ChampionshipShell() {
  return (
    <SafeAreaView style={styles.page}>
      <View style={styles.content}>
        <Text style={styles.eyebrow}>CHAMPIONSHIP</Text>
        <Text accessibilityRole="header" style={styles.title}>Skillsroom Surge</Text>
        <Text style={styles.copy}>Your next challenge starts here.</Text>
        <View style={styles.card}>
          <Text style={styles.cardTitle}>Built for the moment.</Text>
          <Text style={styles.copy}>The championship experience is being prepared.</Text>
        </View>
      </View>
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: '#07090d' },
  content: { flex: 1, justifyContent: 'center', padding: 24, gap: 20 },
  eyebrow: { color: '#dcff63', fontSize: 13, fontWeight: '800', letterSpacing: 2 },
  title: { color: '#f8fafc', fontSize: 40, fontWeight: '900' },
  copy: { color: '#aab4c3', fontSize: 17, lineHeight: 26 },
  card: { backgroundColor: '#111620', borderRadius: 20, padding: 24, gap: 12 },
  cardTitle: { color: '#f8fafc', fontSize: 23, fontWeight: '700' },
})
