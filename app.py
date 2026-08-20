"""
app.py
------
A small Flask server that:
  1. Serves the front-end files (index.html, style.css, script.js)
  2. Exposes a REST API that the front-end calls with fetch() to:
       - register / log in accounts (passwords hashed with bcrypt)
       - manage lab equipment + the time slots each item can be booked in
       - create / cancel / complete bookings

Passwords are hashed with bcrypt before they ever touch the database —
nothing is ever stored, logged, or returned in plain text.

There is still no server-side session/cookie here, on purpose (this is a
small student project, not a production auth system). Once /api/auth/login
succeeds, the front-end simply remembers the returned user in
localStorage, the same way the previous version did. See the README for
notes on what you'd add for real production security (sessions/JWT,
rate-limiting, email verification, etc).
"""

import os
import re
from datetime import datetime

import bcrypt
from bson.objectid import ObjectId
from dotenv import load_dotenv
from flask import Flask, jsonify, request, send_from_directory

from database import (
    bookings_collection,
    equipment_collection,
    equipment_requests_collection,
    users_collection,
)

load_dotenv()

app = Flask(__name__, static_folder=None)

ADMIN_SECRET_KEY = os.getenv("ADMIN_SECRET_KEY", "")
TIME_RE = re.compile(r"^([01]\d|2[0-3]):[0-5]\d$")  # "HH:MM", 24-hour


# --------------------------------------------------------------------------
# Helpers — turn MongoDB documents into plain JSON for the front-end
# --------------------------------------------------------------------------
def user_to_json(user):
    """Never include the password hash in anything sent to the browser."""
    return {
        "id": str(user["_id"]),
        "username": user.get("username", ""),
        "email": user.get("email", ""),
        "role": user.get("role", ""),
    }


def equipment_to_json(item):
    return {
        "id": str(item["_id"]),
        "name": item.get("name", ""),
        "category": item.get("category", ""),
        "quantity": item.get("quantity", 0),
        "duration": item.get("duration", 0),
        "description": item.get("description", ""),
        "slots": item.get("slots", []),
    }


def booking_to_json(item):
    return {
        "id": str(item["_id"]),
        "studentName": item.get("student_name", ""),
        "studentEmail": item.get("student_email", ""),
        "equipmentId": item.get("equipment_id", ""),
        "equipmentName": item.get("equipment_name", ""),
        "date": item.get("date", ""),
        "time": item.get("time", ""),
        "duration": item.get("duration", 0),
        "status": item.get("status", ""),
    }


def equipment_request_to_json(item):
    return {
        "id": str(item["_id"]),
        "studentName": item.get("student_name", ""),
        "studentEmail": item.get("student_email", ""),
        "name": item.get("name", ""),
        "category": item.get("category", ""),
        "quantity": item.get("quantity", 0),
        "description": item.get("description", ""),
        "status": item.get("status", "Pending"),
        "createdAt": item.get("created_at").isoformat() if item.get("created_at") else "",
    }


def clean_slots(raw_slots):
    """Keep only well-formed, de-duplicated 'HH:MM' strings, sorted."""
    if not isinstance(raw_slots, list):
        return []
    valid = {s.strip() for s in raw_slots if isinstance(s, str) and TIME_RE.match(s.strip())}
    return sorted(valid)


# --------------------------------------------------------------------------
# Serve the front-end
# --------------------------------------------------------------------------
@app.route("/")
def index():
    return send_from_directory(".", "index.html")


@app.route("/style.css")
def style():
    return send_from_directory(".", "style.css")


@app.route("/script.js")
def script():
    return send_from_directory(".", "script.js")


# --------------------------------------------------------------------------
# Auth API
# --------------------------------------------------------------------------
@app.route("/api/auth/register", methods=["POST"])
def register():
    data = request.get_json() or {}
    username = (data.get("username") or "").strip()
    email = (data.get("email") or "").strip().lower()
    password = data.get("password") or ""
    role = (data.get("role") or "").strip().lower()
    secret_key = data.get("secretKey") or ""

    if not username or not email or not password:
        return jsonify({"error": "Username, email, and password are all required."}), 400
    if role not in ("student", "admin"):
        return jsonify({"error": "Role must be either 'student' or 'admin'."}), 400
    if len(password) < 6:
        return jsonify({"error": "Password must be at least 6 characters long."}), 400
    if "@" not in email or "." not in email.split("@")[-1]:
        return jsonify({"error": "Please enter a valid email address."}), 400

    if role == "admin":
        if not ADMIN_SECRET_KEY or secret_key != ADMIN_SECRET_KEY:
            return jsonify({"error": "That admin secret key is incorrect."}), 403

    if users_collection.find_one({"email": email}):
        return jsonify({"error": "An account with this email already exists."}), 400
    if users_collection.find_one({"username": username}):
        return jsonify({"error": "That username is already taken."}), 400

    password_hash = bcrypt.hashpw(password.encode("utf-8"), bcrypt.gensalt())

    result = users_collection.insert_one(
        {
            "username": username,
            "email": email,
            "password_hash": password_hash,
            "role": role,
            "created_at": datetime.utcnow(),
        }
    )
    user = users_collection.find_one({"_id": result.inserted_id})
    return jsonify(user_to_json(user)), 201


@app.route("/api/auth/login", methods=["POST"])
def login():
    data = request.get_json() or {}
    email = (data.get("email") or "").strip().lower()
    password = data.get("password") or ""

    generic_error = "Invalid email or password."

    if not email or not password:
        return jsonify({"error": generic_error}), 400

    user = users_collection.find_one({"email": email})
    if not user:
        return jsonify({"error": generic_error}), 401

    stored_hash = user.get("password_hash")
    if not stored_hash or not bcrypt.checkpw(password.encode("utf-8"), stored_hash):
        return jsonify({"error": generic_error}), 401

    return jsonify(user_to_json(user))


# --------------------------------------------------------------------------
# Equipment API (admin manages; everyone can read)
# --------------------------------------------------------------------------
@app.route("/api/equipment", methods=["GET"])
def get_equipment():
    """Return every equipment item, sorted by name."""
    items = equipment_collection.find().sort("name", 1)
    return jsonify([equipment_to_json(item) for item in items])


@app.route("/api/equipment", methods=["POST"])
def add_equipment():
    """Add a new equipment item, including the slots the admin picked."""
    data = request.get_json() or {}
    doc = {
        "name": (data.get("name") or "").strip(),
        "category": (data.get("category") or "").strip(),
        "quantity": int(data.get("quantity", 0) or 0),
        "duration": int(data.get("duration", 0) or 0),
        "description": (data.get("description") or "").strip(),
        "slots": clean_slots(data.get("slots")),
    }
    if not doc["name"] or not doc["category"]:
        return jsonify({"error": "Name and category are required."}), 400

    result = equipment_collection.insert_one(doc)
    item = equipment_collection.find_one({"_id": result.inserted_id})
    return jsonify(equipment_to_json(item)), 201


@app.route("/api/equipment/<equipment_id>", methods=["PUT"])
def update_equipment(equipment_id):
    """Edit an existing equipment item, including its slot list."""
    data = request.get_json() or {}
    equipment_collection.update_one(
        {"_id": ObjectId(equipment_id)},
        {
            "$set": {
                "name": (data.get("name") or "").strip(),
                "category": (data.get("category") or "").strip(),
                "quantity": int(data.get("quantity", 0) or 0),
                "duration": int(data.get("duration", 0) or 0),
                "description": (data.get("description") or "").strip(),
                "slots": clean_slots(data.get("slots")),
            }
        },
    )
    item = equipment_collection.find_one({"_id": ObjectId(equipment_id)})
    return jsonify(equipment_to_json(item))


@app.route("/api/equipment/<equipment_id>", methods=["DELETE"])
def delete_equipment(equipment_id):
    """Remove an equipment item."""
    equipment_collection.delete_one({"_id": ObjectId(equipment_id)})
    return jsonify({"message": "Equipment deleted."})


@app.route("/api/equipment/<equipment_id>/slots", methods=["GET"])
def get_equipment_slots(equipment_id):
    """
    For the movie-ticket-style booking screen: given a date, return every
    slot the admin configured for this equipment, each tagged as
    'available' or 'booked' for that specific date.
    """
    date = request.args.get("date", "")
    equipment = equipment_collection.find_one({"_id": ObjectId(equipment_id)})
    if not equipment:
        return jsonify({"error": "Equipment not found."}), 404

    taken = {
        b["time"]
        for b in bookings_collection.find(
            {"equipment_id": equipment_id, "date": date, "status": "Booked"}
        )
    }

    slots = [
        {"time": t, "status": "booked" if t in taken else "available"}
        for t in equipment.get("slots", [])
    ]
    return jsonify({"duration": equipment.get("duration", 0), "slots": slots})


# --------------------------------------------------------------------------
# Equipment Request API
# (students suggest equipment that isn't in the inventory yet; admins
#  review the suggestions and can turn one into a real equipment item)
# --------------------------------------------------------------------------
REQUEST_STATUSES = ("Pending", "Fulfilled", "Dismissed")


@app.route("/api/equipment-requests", methods=["GET"])
def get_equipment_requests():
    """Return every equipment request, most recent first."""
    items = equipment_requests_collection.find().sort("_id", -1)
    return jsonify([equipment_request_to_json(item) for item in items])


@app.route("/api/equipment-requests", methods=["POST"])
def add_equipment_request():
    """A student submits a request for equipment they'd like to see added."""
    data = request.get_json() or {}
    doc = {
        "student_name": (data.get("studentName") or "").strip(),
        "student_email": (data.get("studentEmail") or "").strip().lower(),
        "name": (data.get("name") or "").strip(),
        "category": (data.get("category") or "").strip(),
        "quantity": int(data.get("quantity", 1) or 1),
        "description": (data.get("description") or "").strip(),
        "status": "Pending",
        "created_at": datetime.utcnow(),
    }
    if not doc["name"] or not doc["description"]:
        return jsonify({"error": "Equipment name and description/reason are required."}), 400
    if not doc["student_name"] or not doc["student_email"]:
        return jsonify({"error": "You must be logged in as a student to submit a request."}), 400

    result = equipment_requests_collection.insert_one(doc)
    item = equipment_requests_collection.find_one({"_id": result.inserted_id})
    return jsonify(equipment_request_to_json(item)), 201


@app.route("/api/equipment-requests/<request_id>/status", methods=["PUT"])
def update_equipment_request_status(request_id):
    """Admin marks a request as Fulfilled (added to inventory) or Dismissed."""
    data = request.get_json() or {}
    status = (data.get("status") or "").strip()
    if status not in REQUEST_STATUSES:
        return jsonify({"error": f"Status must be one of: {', '.join(REQUEST_STATUSES)}."}), 400

    equipment_requests_collection.update_one(
        {"_id": ObjectId(request_id)}, {"$set": {"status": status}}
    )
    item = equipment_requests_collection.find_one({"_id": ObjectId(request_id)})
    if not item:
        return jsonify({"error": "Request not found."}), 404
    return jsonify(equipment_request_to_json(item))


@app.route("/api/equipment-requests/<request_id>", methods=["DELETE"])
def delete_equipment_request(request_id):
    """Remove a request (e.g. clean up old fulfilled/dismissed ones)."""
    equipment_requests_collection.delete_one({"_id": ObjectId(request_id)})
    return jsonify({"message": "Request deleted."})


# --------------------------------------------------------------------------
# Booking API
# --------------------------------------------------------------------------
@app.route("/api/bookings", methods=["GET"])
def get_bookings():
    """Return every booking, most recent first."""
    items = bookings_collection.find().sort("_id", -1)
    return jsonify([booking_to_json(item) for item in items])


@app.route("/api/bookings", methods=["POST"])
def add_booking():
    """
    Create a booking, but only if:
      - the chosen time is actually one of the equipment's configured slots
      - the equipment still has stock left, and
      - nobody else already booked that exact equipment/date/time
    """
    data = request.get_json() or {}
    equipment_id = data.get("equipmentId", "")
    date = data.get("date", "")
    time = data.get("time", "")
    student_name = data.get("studentName", "")
    student_email = data.get("studentEmail", "")

    if not equipment_id or not date or not time:
        return jsonify({"error": "Please choose a date and a time slot."}), 400

    try:
        if datetime.strptime(date, "%Y-%m-%d").date() < datetime.utcnow().date():
            return jsonify({"error": "You can't book a date in the past."}), 400
    except ValueError:
        return jsonify({"error": "That date doesn't look valid."}), 400

    equipment = equipment_collection.find_one({"_id": ObjectId(equipment_id)})
    if not equipment:
        return jsonify({"error": "This equipment no longer exists."}), 404
    if time not in equipment.get("slots", []):
        return jsonify({"error": "That time is not an available slot for this equipment."}), 400
    if int(equipment.get("quantity", 0)) <= 0:
        return jsonify({"error": "This equipment is not available."}), 400

    clash = bookings_collection.find_one(
        {
            "equipment_id": equipment_id,
            "date": date,
            "time": time,
            "status": "Booked",
        }
    )
    if clash:
        return jsonify({"error": "That slot was just booked by someone else. Pick another."}), 400

    equipment_collection.update_one({"_id": equipment["_id"]}, {"$inc": {"quantity": -1}})

    result = bookings_collection.insert_one(
        {
            "student_name": student_name,
            "student_email": student_email,
            "equipment_id": equipment_id,
            "equipment_name": equipment.get("name", ""),
            "date": date,
            "time": time,
            "duration": equipment.get("duration", 0),
            "status": "Booked",
        }
    )
    booking = bookings_collection.find_one({"_id": result.inserted_id})
    return jsonify(booking_to_json(booking)), 201


@app.route("/api/bookings/<booking_id>/cancel", methods=["PUT"])
def cancel_booking(booking_id):
    """Cancel a booking and give the equipment unit back to the stock."""
    booking = bookings_collection.find_one({"_id": ObjectId(booking_id)})
    if not booking:
        return jsonify({"error": "Booking not found."}), 404

    if booking.get("status") == "Booked":
        bookings_collection.update_one(
            {"_id": booking["_id"]}, {"$set": {"status": "Cancelled"}}
        )
        equipment_collection.update_one(
            {"_id": ObjectId(booking["equipment_id"])}, {"$inc": {"quantity": 1}}
        )

    return jsonify({"message": "Booking cancelled."})


@app.route("/api/bookings/<booking_id>/complete", methods=["PUT"])
def complete_booking(booking_id):
    """Mark a booking's lab session as finished (used by the demo session screen)."""
    booking = bookings_collection.find_one({"_id": ObjectId(booking_id)})
    if not booking:
        return jsonify({"error": "Booking not found."}), 404

    if booking.get("status") == "Booked":
        bookings_collection.update_one(
            {"_id": booking["_id"]}, {"$set": {"status": "Completed"}}
        )
        equipment_collection.update_one(
            {"_id": ObjectId(booking["equipment_id"])}, {"$inc": {"quantity": 1}}
        )

    return jsonify({"message": "Session completed."})


if __name__ == "__main__":
    app.run(debug=True)
