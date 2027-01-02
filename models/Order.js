
const mongoose = require('mongoose')

// Order Item Schema
const orderItemSchema = new mongoose.Schema({
    product: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Product',
        required: true
    },
    productName: {
        type: String,
        required: true,
        trim: true
    },
    author: {
        type: String,
        trim: true
    },
    productImage: {
        type: [String],
        required: true
    },
    quantity: {
        type: Number,
        required: true,
        min: 1
    },
    originalPrice: {
        type: Number,
        required: true,
        min: 0
    },
    price: {
        type: Number,
        required: true,
        min: 0
    },
    discountPercentage: {
        type: Number,
        default: 0,
        min: 0,
        max: 100
    },
    totalPrice: {
        type: Number,
        required: true,
        min: 0
    },
    returnStatus: {
        type: String,
        enum: [
            'Not Requested',
            'Return Requested',
            'Return Approved',
            'Return Rejected'
        ],
        default: 'Not Requested'
    },
    returnRequestType: {
        type: String,
        enum: ['Item', 'Order'],
        default: null
    },
    returnReason: {
        type: String,
        trim: true
    },
    returnRequestedAt: {
        type: Date
    },
    returnReviewedAt: {
        type: Date
    }
})

// Shipping Address Snapshot Schema
const shippingAddressSchema = new mongoose.Schema({
    addressType: {
        type: String,
        enum: ['Home', 'Office', 'Other'],
        required: true
    },
    name: {
        type: String,
        required: true,
        trim: true
    },
    phone: {
        type: String,
        required: true,
        trim: true
    },
    altPhone: {
        type: String,
        trim: true
    },
    fullAddress: {
        type: String,
        required: true,
        trim: true
    },
    landmark: {
        type: String,
        trim: true
    },
    city: {
        type: String,
        required: true,
        trim: true
    },
    state: {
        type: String,
        required: true,
        trim: true
    },
    pincode: {
        type: String,
        required: true,
        trim: true
    }
}, { _id: false })

// Main Order Schema
const orderSchema = new mongoose.Schema({
    user: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
        required: true
    },
    orderId: {
        type: String,
        required: true,
        unique: true
    },
    orderItems: {
        type: [orderItemSchema],
        required: true
    },
    shippingAddress: {
        type: shippingAddressSchema,
        required: true
    },
    subtotal: {
        type: Number,
        required: true,
        min: 0
    },
    shippingCharge: {
        type: Number,
        default: 0,
        min: 0
    },
    tax: {
        type: Number,
        default: 0,
        min: 0
    },
    discount: {
        type: Number,
        default: 0,
        min: 0
    },
    finalAmount: {
        type: Number,
        required: true,
        min: 0
    },
    paymentMethod: {
        type: String,
        enum: ['COD','Razorpay'],
        default: 'COD',
        required: true
    },
    razorpayOrderId: {
        type: String
    },
    razorpayPaymentId: {
        type: String
    },
    paymentStatus: {
        type: String,
        enum: ['Pending', 'Paid', 'Failed', 'Refunded'],
        default: 'Pending'
    },
    orderStatus: {
        type: String,
        enum: ['Pending','Confirmed', 'Packed', 'Shipped', 'Delivered', 'Cancelled', 'Returned'],
        default: 'Confirmed'
    },
    cancellationReason: {
        type: String,
        trim: true
    },
    
    cancelledItems: [
        {
            orderItemId: {
                type: mongoose.Schema.Types.ObjectId,
                required: true
            },
            product: {
                type: mongoose.Schema.Types.ObjectId,
                ref: 'Product',
                required: true
            },
            productName: {
                type: String,
                required: true,
                trim: true
            },
            quantity: {
                type: Number,
                required: true,
                min: 1
            },
            price: {
                type: Number,
                required: true,
                min: 0
            },
            totalPrice: {
                type: Number,
                required: true,
                min: 0
            },
            reason: {
                type: String,
                trim: true,
                required: true
            },
            cancelledAt: {
                type: Date,
                default: Date.now
            }
        }
    ]

}, { timestamps: true })

module.exports = mongoose.model('Order', orderSchema)
