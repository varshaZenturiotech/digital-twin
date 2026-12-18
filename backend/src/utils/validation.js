const clampNumber = (value, min, max, allowNaN = false) => {
  const num = Number(value);
  if (!Number.isFinite(num)) {
    return allowNaN ? num : null;
  }
  if (num < min || num > max) {
    return null;
  }
  return num;
};

const buildApiError = (error, message, status = 400) => ({
  success: false,
  error,
  message,
  status,
});

const validateSensorValue = (sensorType, value, options = {}) => {
  const rawValue = Number(value);
  if (!Number.isFinite(rawValue)) {
    return {
      valid: false,
      message: `Value for ${sensorType || "sensor"} must be a valid number`,
      value: null,
    };
  }

  switch (sensorType) {
    case "temperature": {
      const temp = clampNumber(rawValue, -50, 80);
      if (temp === null) {
        return { valid: false, message: "Temperature must be between -50 and 80", value: null };
      }
      return { valid: true, value: temp };
    }
    case "humidity": {
      const humidity = clampNumber(rawValue, 0, 100);
      if (humidity === null) {
        return { valid: false, message: "Humidity must be between 0 and 100", value: null };
      }
      return { valid: true, value: humidity };
    }
    case "occupancy": {
      const roomCapacity = Number(options.roomCapacity ?? 0);
      const occupancy = clampNumber(rawValue, 0, roomCapacity > 0 ? roomCapacity : 1000);
      if (occupancy === null) {
        return { valid: false, message: `Occupancy must be between 0 and ${roomCapacity || 1000}`, value: null };
      }
      return { valid: true, value: occupancy };
    }
    case "brightness": {
      const brightness = clampNumber(rawValue, 0, 100);
      if (brightness === null) {
        return { valid: false, message: "Brightness must be between 0 and 100", value: null };
      }
      return { valid: true, value: brightness };
    }
    case "speed": {
      const speed = clampNumber(rawValue, 0, 5);
      if (speed === null) {
        return { valid: false, message: "Fan speed must be between 0 and 5", value: null };
      }
      return { valid: true, value: speed };
    }
    case "targetTemperature": {
      const temp = clampNumber(rawValue, 16, 30);
      if (temp === null) {
        return { valid: false, message: "Target temperature must be between 16 and 30", value: null };
      }
      return { valid: true, value: temp };
    }
    case "rotation": {
      const rotation = clampNumber(rawValue, -90, 90);
      if (rotation === null) {
        return { valid: false, message: "Rotation must be between -90 and 90", value: null };
      }
      return { valid: true, value: rotation };
    }
    case "volume": {
      const volume = clampNumber(rawValue, 0, 100);
      if (volume === null) {
        return { valid: false, message: "Volume must be between 0 and 100", value: null };
      }
      return { valid: true, value: volume };
    }
    case "energy": {
      const energy = clampNumber(rawValue, 0, Number.MAX_SAFE_INTEGER);
      if (energy === null) {
        return { valid: false, message: "Energy must be non-negative", value: null };
      }
      return { valid: true, value: energy };
    }
    case "power": {
      const power = clampNumber(rawValue, 0, 1);
      if (power === null) {
        return { valid: false, message: "Power must be 0 or 1", value: null };
      }
      return { valid: true, value: power };
    }
    default: {
      return { valid: true, value: rawValue };
    }
  }
};

module.exports = {
  buildApiError,
  validateSensorValue,
};
