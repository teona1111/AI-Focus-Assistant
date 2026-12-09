import struct
import numpy as np


class Paket:
    def __init__(self, id, ts, data, counter=None):
        self.id = id
        self.ts = ts
        self.data = data
        self.counter = counter


def crc16_compute(data):
    crc = 0xFFFF
    for byte in data:
        crc ^= byte
        for _ in range(8):
            if crc & 1:
                crc = (crc >> 1) ^ 0xA001
            else:
                crc >>= 1
    return crc & 0xFFFF


def _read_unstuffed(data, pos):
    byte = data[pos]
    if byte == 0xFE:
        if pos + 1 >= len(data):
            return None
        return byte ^ data[pos + 1], pos + 2
    return byte, pos + 1


def _extract_one(data, sync_pos):
    pos = sync_pos + 2

    if pos >= len(data):
        return None

    counter = data[pos]
    pos += 1

    payload = bytearray()

    while len(payload) < 6:
        if pos >= len(data):
            return None
        result = _read_unstuffed(data, pos)
        if result is None:
            return None
        value, pos = result
        payload.append(value)

    chunks_size = struct.unpack_from("<H", payload, 4)[0] + 1
    expected_payload_size = 4 + 2 + chunks_size + 2

    if chunks_size < 1 or expected_payload_size > 65543:
        return "invalid", pos

    while len(payload) < expected_payload_size:
        if pos >= len(data):
            return None

        if data[pos:pos + 2] == b"\xFF\xFF":
            return "invalid", pos

        result = _read_unstuffed(data, pos)
        if result is None:
            return None
        value, pos = result
        payload.append(value)

    raw_packet = bytes([counter]) + bytes(data[sync_pos + 3:pos])
    return raw_packet, pos


def extract_packets(data):
    packets = []
    pos = 0

    while True:
        sync_pos = data.find(b"\xFF\xFF", pos)
        if sync_pos < 0:
            break

        result = _extract_one(data, sync_pos)

        if result is None:
            break

        packet, next_pos = result

        if packet == "invalid":
            pos = max(next_pos, sync_pos + 2)
            continue

        packets.append(packet)
        pos = next_pos

    return packets

def extract_packets_incremental(buffer):
    packets = []
    pos = 0

    while True:
        sync_pos = buffer.find(b"\xFF\xFF", pos)

        if sync_pos < 0:
            # Ohranimo zadnji FF, če je začetek sinhronizacije.
            remaining = buffer[-1:] if buffer.endswith(b"\xFF") else b""
            return packets, remaining

        result = _extract_one(buffer, sync_pos)

        if result is None:
            # Paket še ni v celoti prispel.
            return packets, buffer[sync_pos:]

        packet, next_pos = result

        if packet == "invalid":
            pos = max(next_pos, sync_pos + 2)
            continue

        parsed = parse_packet(packet)

        if parsed is not None:
            packets.extend(parsed)

        pos = next_pos

def parse_packet(raw_packet):
    if len(raw_packet) < 1:
        return None

    counter = raw_packet[0]
    stuffed_payload = raw_packet[1:]

    payload = bytearray()
    pos = 0
    while pos < len(stuffed_payload):
        result = _read_unstuffed(stuffed_payload, pos)
        if result is None:
            return None
        value, pos = result
        payload.append(value)

    if len(payload) < 8:
        return None

    timestamp = struct.unpack_from("<I", payload, 0)[0]
    chunks_size = struct.unpack_from("<H", payload, 4)[0] + 1

    expected_size = 4 + 2 + chunks_size + 2
    if len(payload) != expected_size:
        return None

    received_crc = struct.unpack_from("<H", payload, len(payload) - 2)[0]
    calculated_crc = crc16_compute(payload[:-2])
    if received_crc != calculated_crc:
        return None

    chunks_end = len(payload) - 2
    pos = 6
    packets = []

    while pos < chunks_end:
        if pos + 4 > chunks_end:
            return None

        sensor_id = payload[pos]
        chunk_size = struct.unpack_from("<H", payload, pos + 1)[0] + 1
        chunk_start = pos + 4
        chunk_end = chunk_start + chunk_size

        if chunk_end > chunks_end:
            return None

        chunk = bytes(payload[chunk_start:chunk_end])

        if sensor_id in (0x01, 0x02, 0x03):
            if chunk_size % 6 != 0:
                return None
            samples = np.array(
                [struct.unpack_from("<hhh", chunk, i)
                 for i in range(0, chunk_size, 6)],
                dtype=np.int16
            ).reshape(-1, 3)

        elif sensor_id == 0x04:
            samples = np.frombuffer(chunk, dtype=np.int8).copy()

        elif sensor_id in (0x05, 0x06):
            if chunk_size % 2 != 0:
                return None
            samples = np.frombuffer(chunk, dtype="<u2").copy()

        else:
            samples = np.frombuffer(chunk, dtype=np.uint8).copy()

        packets.append(Paket(sensor_id, timestamp / 1000.0, samples, counter))
        pos = chunk_end

    if pos != chunks_end:
        return None

    return packets


def decode_file(filename):
    with open(filename, "rb") as file:
        data = file.read()

    raw_packets = extract_packets(data)
    decoded = []

    for raw in raw_packets:
        parsed = parse_packet(raw)
        if parsed is not None:
            decoded.extend(parsed)

    return decoded, raw_packets


if __name__ == "__main__":
    filename = input("Enter .bin filename: ").strip()
    try:
        decoded, raw = decode_file(filename)
        print(f"Extracted binary packets: {len(raw)}")
        print(f"Decoded sensor chunks: {len(decoded)}")

        from collections import Counter
        counts = Counter(packet.id for packet in decoded)
        for sensor_id, count in sorted(counts.items()):
            sample_count = sum(len(p.data) for p in decoded if p.id == sensor_id)
            print(f"Sensor {sensor_id}: {count} chunks, {sample_count} samples")
    except Exception as error:
        print(f"Error: {error}")