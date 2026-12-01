// ============================================================================
// Bajas de turnos: bloqueo cercano a la clase
// ----------------------------------------------------------------------------
//  Una persona no puede borrarse de su turno desde 15 minutos antes de que
//  empiece la clase hasta que termina (los admins quedan exentos).
// ============================================================================

const ZONA_HORARIA = 'America/Argentina/Buenos_Aires';

const MINUTOS_BLOQUEO_ANTES = 15;      // desde cuándo antes de la clase no se puede borrar
const DURACION_CLASE_MIN = 60;         // hasta cuándo, después de empezar, sigue sin poderse

// Igual que en utils/enviarAvisoReserva.js: el calendario se reinicia los sábados
// a las 15 hs UTC (12 hs de Argentina) y desde ahí los horarios son de la semana
// siguiente, así que un turno de "sábado" ya no está "cerca" pasado ese momento.
const REINICIO_SABADO_MINUTOS = 12 * 60;

const DIAS_EN_INGLES = {
    Sunday: 'domingo',
    Monday: 'lunes',
    Tuesday: 'martes',
    Wednesday: 'miércoles',
    Thursday: 'jueves',
    Friday: 'viernes',
    Saturday: 'sábado',
};

const formateadorArgentina = new Intl.DateTimeFormat('en-US', {
    timeZone: ZONA_HORARIA,
    hourCycle: 'h23',
    weekday: 'long',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
});

// Día de la semana y minutos desde las 00:00 en hora argentina
const ahoraEnArgentina = (ms = Date.now()) => {
    const partes = {};
    formateadorArgentina.formatToParts(new Date(ms)).forEach((parte) => {
        partes[parte.type] = parte.value;
    });

    return {
        dia: DIAS_EN_INGLES[partes.weekday],
        minutos: Number(partes.hour) * 60 + Number(partes.minute) + Number(partes.second) / 60,
    };
};

// ¿Está demasiado cerca la clase como para borrarse?
// Devuelve { bloqueado, enCurso, minutosParaInicio }.
const estadoBloqueoBaja = ({ day, hour }, ms = Date.now()) => {
    const horaClase = Number(hour);
    if (!Number.isInteger(horaClase)) return { bloqueado: false };

    const ahora = ahoraEnArgentina(ms);
    if (ahora.dia !== day) return { bloqueado: false };
    if (day === 'sábado' && ahora.minutos >= REINICIO_SABADO_MINUTOS) return { bloqueado: false };

    const minutosParaInicio = horaClase * 60 - ahora.minutos; // negativo: la clase ya empezó
    if (minutosParaInicio > MINUTOS_BLOQUEO_ANTES || minutosParaInicio <= -DURACION_CLASE_MIN) {
        return { bloqueado: false };
    }

    return {
        bloqueado: true,
        enCurso: minutosParaInicio <= 0,
        minutosParaInicio: Math.max(0, Math.ceil(minutosParaInicio)),
    };
};

module.exports = {
    ZONA_HORARIA,
    MINUTOS_BLOQUEO_ANTES,
    DURACION_CLASE_MIN,
    ahoraEnArgentina,
    estadoBloqueoBaja,
};
