import { Text, View } from './themedNative';
import { RNMLKitFaceDetector, type RNMLKitFace } from '@infinitered/react-native-mlkit-face-detection';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { File } from 'expo-file-system';
import { useEffect, useRef, useState } from 'react';
import { Modal, StyleSheet } from 'react-native';
import type { ApplicationFile } from './roleApplications';
import { Button, styles } from './ui';

const instructions = ['Look straight ahead with your eyes open.', 'Close both eyes, then open them again.', 'Slowly turn your head to one side.', 'Face forward again and hold still.'];

function discard(uri: string) {
  try { new File(uri).delete(); } catch {}
}

export function RiderFaceCapture({ onCapture, onClose }: { onCapture: (file: ApplicationFile) => void; onClose: () => void }) {
  const [permission, requestPermission] = useCameraPermissions();
  const [ready, setReady] = useState(false);
  const [running, setRunning] = useState(false);
  const [step, setStep] = useState(0);
  const [error, setError] = useState('');
  const camera = useRef<CameraView>(null);
  const active = useRef(false);

  useEffect(() => {
    active.current = true;
    return () => { active.current = false; };
  }, []);

  async function verify() {
    if (!ready || running || !camera.current) return;
    setError('');
    setStep(0);
    setRunning(true);
    try {
      const detector = new RNMLKitFaceDetector({ performanceMode: 'fast', classificationMode: true, minFaceSize: 0.18 }, true);
      await detector.initialize();
      if (detector.status !== 'ready') throw new Error('Face verification could not start. Please try again.');
      let stage = 0;
      let sawClosedEyes = false;
      let frontYaw = 0;
      let stable: RNMLKitFace | undefined;
      let stableFrames = 0;
      let deadline = Date.now() + 15000;
      while (active.current && Date.now() < deadline && camera.current) {
        const previousStage = stage;
        const photo = await camera.current.takePictureAsync({ quality: 0.38, shutterSound: false });
        if (!photo?.uri) continue;
        let keep = false;
        try {
          if (!active.current) return;
          const result = await detector.detectFaces(photo.uri);
          if (!active.current) return;
          if (!Array.isArray(result?.faces)) throw new Error('Face detection could not read the camera image. Please try again.');
          if (result.faces.length !== 1) {
            stableFrames = 0;
            stable = undefined;
          } else {
            const face = result.faces[0];
            const yaw = face.headEulerAngleY;
            if (typeof yaw !== 'number') continue;
            const left = face.leftEyeOpenProbability ?? -1;
            const right = face.rightEyeOpenProbability ?? -1;
            const open = left > 0.65 && right > 0.65;
            if (stage === 0 && open && Math.abs(yaw) < 12) {
              frontYaw = yaw;
              stage = 1;
            } else if (stage === 1 && Math.abs(yaw) < 15) {
              if (left >= 0 && right >= 0 && left < 0.28 && right < 0.28) sawClosedEyes = true;
              if (sawClosedEyes && open) stage = 2;
            } else if (stage === 2 && Math.abs(yaw - frontYaw) >= 19) {
              stage = 3;
            } else if (stage === 3) {
              if (Math.abs(yaw - frontYaw) < 10 && open) {
                stableFrames = stable && Math.abs(yaw - (stable.headEulerAngleY ?? yaw)) < 5
                  && Math.abs(face.frame.size.x - stable.frame.size.x) < photo.width * 0.045
                  && Math.abs(face.frame.origin.x - stable.frame.origin.x) < photo.width * 0.04
                  && Math.abs(face.frame.origin.y - stable.frame.origin.y) < photo.height * 0.04 ? stableFrames + 1 : 1;
                stable = face;
                if (stableFrames >= 3) {
                  keep = true;
                  onCapture({ uri: photo.uri, name: 'live-photo.jpg', type: 'image/jpeg' });
                  return;
                }
              } else {
                stableFrames = 0;
                stable = undefined;
              }
            }
          }
          if (previousStage !== stage) {
            deadline = Date.now() + 15000;
            setStep(stage);
          }
        } finally {
          if (!keep) discard(photo.uri);
        }
        await new Promise((resolve) => setTimeout(resolve, 120));
      }
      if (active.current) setError('Could not complete the check. Keep one face well lit and centered, then retry.');
    } catch (error) {
      if (active.current) setError(error instanceof Error ? error.message : 'Face verification failed. Please try again.');
    } finally {
      if (active.current) setRunning(false);
    }
  }

  return <Modal onRequestClose={onClose} animationType="slide">
    <View style={{ flex: 1, gap: 12, padding: 20, paddingTop: 48, backgroundColor: 'white' }}>
      <Text style={styles.heading}>Verify your face</Text>
      <Text accessibilityLiveRegion="polite" style={styles.body}>
        {running ? instructions[step] : 'Position your face inside the frame. Use even lighting.'}
      </Text>
      {permission?.granted ? <>
        <View style={{ flex: 1, minHeight: 180, maxHeight: 420, borderRadius: 18, overflow: 'hidden' }}>
          <CameraView ref={camera} facing="front" mode="picture" style={StyleSheet.absoluteFill}
            onCameraReady={() => setReady(true)} onMountError={() => setError('Could not open the front camera.')} />
          <View pointerEvents="none" style={{ position: 'absolute', top: '14%', bottom: '14%', left: '20%', right: '20%',
            borderRadius: 120, borderWidth: 2, borderColor: 'white' }} />
        </View>
        <Button title={running ? 'Checking your face…' : 'Start face check'} disabled={!ready || running} action={() => void verify()} />
      </> : <>
        <Text style={styles.body}>Allow camera access to complete the live face check.</Text>
        <Button title="Allow camera access" disabled={!permission?.canAskAgain} action={() => void requestPermission()} />
        {permission && !permission.canAskAgain ? <Text style={styles.body}>Enable camera access for RSS Foods in your phone settings.</Text> : null}
      </>}
      {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
      <Button title="Cancel" secondary action={onClose} />
    </View>
  </Modal>;
}
