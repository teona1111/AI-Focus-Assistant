from notifications import show_notification
state_history = []
last_notification = ""
notifications_enabled = False
from flask import (
    Flask,
    jsonify,
    render_template,
    Response,
    request
)

from flask_cors import CORS
import cv2
import threading
import time

from sensor_predictor import SensorPredictor
from eye_predictor import EyePredictor
from fusion import fuse_predictions


app = Flask(__name__)
CORS(app, resources={
    r"/api/*": {"origins": ["http://localhost:5173"]}
})

sensor = SensorPredictor()

eye = EyePredictor()

latest_sensor = {
    "focus": 0.33,
    "sleepy": 0.33,
    "distracted": 0.33
}
latest_sensor_data = {
    "accelerometer": [],
    "gyroscope": []
}

latest_eye = {
    "open": 1.0,
    "closed": 0.0
}
last_notification = ""


def camera_loop():

    while True:

        try:

            eye.update_frame()

        except Exception as e:

            print(
                "Camera error:",
                e
            )


def eye_loop():

    global latest_eye

    while True:

        try:

            result = eye.predict()

            if result is not None:

                latest_eye = result

        except Exception as e:

            print(
                "Eye error:",
                e
            )

        time.sleep(1)


def sensor_loop():
    global latest_sensor, latest_sensor_data

    while True:
        try:
            result = sensor.predict()

            if result is not None:
                latest_sensor = {
                    "focus": result["focus"],
                    "sleepy": result["sleepy"],
                    "distracted": result["distracted"]
                }

                latest_sensor_data = {
                    "accelerometer": result["accelerometer"],
                    "gyroscope": result["gyroscope"]
                }

        except Exception as e:
            print("Sensor error:", e)


threading.Thread(
    target=camera_loop,
    daemon=True
).start()

threading.Thread(
    target=eye_loop,
    daemon=True
).start()

threading.Thread(
    target=sensor_loop,
    daemon=True
).start()


@app.route("/")
def index():

    return render_template(
        "index.html"
    )

@app.route("/api/status")
@app.route("/status")
def status():

    global last_notification

    try:

        fusion_result = fuse_predictions(
            latest_sensor,
            latest_eye
        )

        state = fusion_result["state"]
        state_history.append(state)
        if len(state_history) > 3:
            state_history.pop(0)

        if len(state_history) == 3:
            same = (state_history[0] == state_history[1] == state_history[2])

            if same and notifications_enabled:
                if (
                    state == "sleepy"
                    and
                    last_notification != "sleepy"
                ):
                    show_notification(
                        "AI Focus Assistant",
                        "You seem tired. Take a short break."
                    )
                    last_notification = "sleepy"

                elif (
                    state == "distracted"
                    and
                    last_notification != "distracted"
                ):

                    show_notification(
                        "AI Focus Assistant",
                        "Stay focused on your work."
                    )

                    last_notification = "distracted"

                elif state == "focus":

                    last_notification = ""

        with sensor.live_data_lock:
            live_sensor_data = {
                "accelerometer": list(sensor.live_data["accelerometer"]),
                "gyroscope": list(sensor.live_data["gyroscope"])
            }


        next_prediction_in = max(
            0,
            10 - (time.time() - sensor.last_ai_prediction)
        )

            
        return jsonify({
            "sensor":
            latest_sensor,

            "eye":
            latest_eye,

            "final":
            fusion_result,

            "sensor_data": live_sensor_data,

            
            "next_sensor_prediction_in":  next_prediction_in,

        })

    except Exception as e:

        return jsonify({

            "error":
            str(e)

        })

@app.route("/api/notifications", methods=["POST"])
def toggle_notifications():
    global notifications_enabled

    data = request.get_json()
    notifications_enabled = data.get("enabled", False)

    return jsonify({
        "enabled": notifications_enabled
    })

@app.route("/video_feed")
def video_feed():

    def generate():

        while True:

            if eye.last_frame is None:

                continue

            ret, buffer = cv2.imencode(
                ".jpg",
                eye.last_frame
            )

            if not ret:

                continue

            frame = buffer.tobytes()

            yield (
                b"--frame\r\n"
                b"Content-Type: image/jpeg\r\n\r\n"
                + frame +
                b"\r\n"
            )

    return Response(
        generate(),
        mimetype=
        "multipart/x-mixed-replace; boundary=frame"
    )


if __name__ == "__main__":

    app.run(
        host="0.0.0.0",
        port=5000,
        debug=False,
        threaded=True
    )