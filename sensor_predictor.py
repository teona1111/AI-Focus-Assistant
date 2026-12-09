import time
import joblib
import serial
import numpy as np
import threading
from collections import deque

from PIL import Image

from parser import extract_packets_incremental, parse_packet
from analysis import sestavi_podatke
from preprocessing import preprocess_signal

from spectrogram import (
    signal_to_spectrogram,
    spectrogram_to_rgb_image
)

PORT = "COM7"
BAUD = 115200

MODEL_PATH = "rf_combined.pkl"

CLASSES = [
    "focus",
    "sleepy",
    "distracted"
]


class SensorPredictor:

    def __init__(self):
        self.live_data = {
            "accelerometer": [],
            "gyroscope": []
        }

        self.live_data_lock = threading.Lock()
        self.packet_buffer = bytearray()
        self.last_ai_prediction = 0
        self.packet_history = deque(maxlen=2000)
        self.packet_history_lock = threading.Lock()

        self.running = False
        self.reader_thread = None
        self.model = joblib.load(MODEL_PATH)
        self.start_reader()

    def crop_or_pad(self, signal, fs, seconds=10):

        target = int(fs * seconds)

        if len(signal) > target:
            return signal[:target]

        if len(signal) < target:
            missing = target - len(signal)

            padding = np.zeros(
                (missing, signal.shape[1])
            )

            signal = np.vstack([
                signal,
                padding
            ])

        return signal

    def prepare_image(self, rgb):

        image = Image.fromarray(rgb)
        image = image.convert("RGBA")
        image = image.resize(
            (64, 64),
            Image.Resampling.BILINEAR
        )

        image = np.array(image)

        return image.flatten()

    def start_reader(self):
        if self.running:
            return

        self.running = True
        self.reader_thread = threading.Thread(
            target=self._reader_loop,
            daemon=True
        )
        self.reader_thread.start()
    def _reader_loop(self):
        ser = None

        try:
            ser = serial.Serial(PORT, BAUD, timeout=0.1)
            time.sleep(2)
            ser.reset_input_buffer()

            # STM32 začnemo pošiljati podatke samo enkrat
            ser.write(b"STREAM\n")
            ser.flush()

            while self.running:
                raw_data = ser.read(2048)

                if not raw_data:
                    continue

                self.packet_buffer.extend(raw_data)

                packets, remaining = extract_packets_incremental(
                    bytes(self.packet_buffer)
                )
                self.packet_buffer = bytearray(remaining)

                for packet in packets:
                    # Shrani paket za AI napoved
                    with self.packet_history_lock:
                        self.packet_history.append(packet)

                    # Posodobi podatke za grafe
                    if packet.id == 1:
                        values = packet.data * 8.75e-3
                        key = "gyroscope"

                    elif packet.id == 2:
                        values = packet.data * 6.125e-5
                        key = "accelerometer"

                    else:
                        continue

                    with self.live_data_lock:
                        self.live_data[key].extend(values.tolist())
                        self.live_data[key] = self.live_data[key][-100:]

        except Exception as e:
            print("Serial reader error:", e)
        finally:
            if ser is not None and ser.is_open:
                try:
                    ser.write(b"OFF\n")
                    ser.flush()
                    time.sleep(0.1)
                except Exception as e:
                    print("Error sending OFF:", e)

                ser.close()

            self.running = False

    def stop_reader(self):
        self.running = False

        if self.reader_thread is not None:
            self.reader_thread.join(timeout=2)
            self.reader_thread = None

    def get_recent_packets(self):
        with self.packet_history_lock:
            return list(self.packet_history)

    def predict(self):
        now = time.time()

        if now - self.last_ai_prediction < 10:
            return None

        self.last_ai_prediction = now

        packets = self.get_recent_packets()
        if not packets:
            return None

        latest_timestamp = max(p.ts for p in packets)
        cutoff = latest_timestamp - 10

        packets = [
            p for p in packets
            if p.ts >= cutoff
        ]

        gyro_packets = [
            p for p in packets if p.id == 1
        ]

        acc_packets = [
            p for p in packets if p.id == 2
        ]

        if len(gyro_packets) == 0 or len(acc_packets) == 0:
            print("No gyro or accelerometer data!")
            return None

        Fg, gyro = sestavi_podatke(gyro_packets)
        Fa, acc = sestavi_podatke(acc_packets)
        gyro_chart = gyro * 8.75e-3
        acc_chart = acc * 6.125e-5

        gyro = preprocess_signal(gyro, Fg)
        acc = preprocess_signal(acc, Fa)

        gyro = self.crop_or_pad(gyro, Fg, 10)
        acc = self.crop_or_pad(acc, Fa, 10)

        gyro_spec = signal_to_spectrogram(gyro, Fg)
        acc_spec = signal_to_spectrogram(acc, Fa)

        gyro_rgb = spectrogram_to_rgb_image(gyro_spec)
        acc_rgb = spectrogram_to_rgb_image(acc_spec)

        gyro_x = self.prepare_image(gyro_rgb)
        acc_x = self.prepare_image(acc_rgb)

        features = np.concatenate([
            gyro_x,
            acc_x
        ])

        prob = self.model.predict_proba([features])[0]

        return {
            "focus": float(prob[0]),
            "sleepy": float(prob[1]),
            "distracted": float(prob[2]),
            "accelerometer": acc_chart[-100:].tolist(),
            "gyroscope": gyro_chart[-100:].tolist()
        }


if __name__ == "__main__":

    predictor = SensorPredictor()

    result = predictor.predict()

    print(result)
