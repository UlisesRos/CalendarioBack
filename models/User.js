const mongoose = require('mongoose');

const UserSchema = new mongoose.Schema({
    username: {
        type: String,
        require: true
    },
    userlastname: {
        type: String,
        require: true
    },
    useremail: {
        type: String,
        require: true,
        unique: true
    },
    documento: {
        type: String,
        unique: true,
        require: true
    },
    userpassword: {
        type: String,
        require: true
    },
    userpaswordc: {
        type: String,
        require: true
    },
    role: {
        type: String,
        default: 'user'
    },
    diasentrenamiento: {
        type: Number,
        require: true
    },
    diasrestantes: {
        type: Number,
        default: 0
    },
    usertelefono: {
        type: Number,
        require: true
    },
    pago: {
        type: Boolean,
        default: false
    },
    // Meses anteriores impagos ('YYYY-MM'). Mientras haya alguno, el usuario no puede inscribirse.
    mesesAdeudados: {
        type: [String],
        default: []
    },
    // Último mes cerrado por el reinicio mensual ('YYYY-MM')
    ultimoCierre: {
        type: String
    },
    metodopago: {
        type: String,
        default: 'MP'
    },
    fechaPago: {
        type: String,
        default: '-'
    },
    descuento: {
        type: String,
        require: false
    },
    ultimoIngreso: {
        type: Date
    },
    historialPagos: [
        {
            fecha: {
                type: Date,
                default: Date.now()
            },
            monto: {
                type: Number,
                require: true
            },
            metodo: {
                type: String,
                default: 'MP'
            },
            // Mes que cubre el pago ('YYYY-MM'); puede ser anterior a la fecha
            mes: {
                type: String
            },
            // ID del pago en Mercado Pago, para no registrarlo dos veces
            paymentId: {
                type: String
            }
        }
    ],
    formularioFBICompletado: {
        type: Boolean,
        default: false
    }
},
{
    timestamps: {
        createdAt: 'created_at',
        updatedAt: false
    },
    versionKey: false
});

const User = mongoose.model('User', UserSchema);

module.exports = User;