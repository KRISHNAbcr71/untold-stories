const User = require('../../models/User')
const Address = require('../../models/Address')
const Cart = require('../../models/Cart')
const CategoryOffer = require('../../models/CategoryOffer')
const ProductOffer = require('../../models/ProductOffer')



const loadCheckout = async (req, res) => {
    try {
        const userId = req.session.user.id

        const user = await User.findById(userId)

        if (!user) {
            return res.redirect('/login')
        }

        const addresses = await Address.find({
            user: userId
        }).sort({ createdAt: 1 })

        const cart = await Cart.findOne({
            user: userId
        }).populate({
            path: 'items.product',
            populate: {
                path: 'category',
                select: 'name isListed isDeleted'
            }
        })

        if (!cart || cart.items.length === 0) {
            return res.redirect('/cart')
        }

        // Calculate Product Offer and Category Offer prices
        const currentDate = new Date()

        let subtotal = 0
        let originalSubtotal = 0
        let itemCount = 0

        for (const item of cart.items) {

            const product = item.product

            if (!product || !product.category) {
                continue
            }

            originalSubtotal += product.price * item.quantity
            itemCount += item.quantity

            // Find applicable Category Offer
            const categoryOffer = await CategoryOffer.findOne({
                category: product.category._id,
                isActive: true,
                isDeleted: false,
                startDate: { $lte: currentDate },
                endDate: { $gte: currentDate }
            })

            // Find applicable Product Offer
            const productOffer = await ProductOffer.findOne({
                product: product._id,
                isActive: true,
                isDeleted: false,
                startDate: { $lte: currentDate },
                endDate: { $gte: currentDate }
            })

            const categoryDiscount = categoryOffer
                ? categoryOffer.discountPercentage
                : 0

            const productDiscount = productOffer
                ? productOffer.discountPercentage
                : 0

            // Apply only the higher discount
            const highestDiscount = Math.max(
                categoryDiscount,
                productDiscount
            )

            let effectivePrice = product.price

            if (highestDiscount > 0) {

                effectivePrice = Number(
                    (
                        product.price -
                        (product.price * highestDiscount / 100)
                    ).toFixed(2)
                )

                product.discountPercentage = highestDiscount
                product.discountedPrice = effectivePrice
            }

            subtotal += effectivePrice * item.quantity
        }

        const totalDiscount = Number(
            (originalSubtotal - subtotal).toFixed(2)
        )

        // Existing address selection logic
        let selectedAddressId = req.session.selectedCheckoutAddress

        let selectedAddress = addresses.find(address =>
            address._id.toString() === selectedAddressId
        )

        if (!selectedAddress) {
            selectedAddress = addresses.find(address => address.isDefault)
            selectedAddressId = selectedAddress
                ? selectedAddress._id.toString()
                : null
            req.session.selectedCheckoutAddress = selectedAddressId
        }

        return res.render('checkout', {
            user,
            addresses,
            cart,
            selectedAddressId,
            subtotal,
            originalSubtotal,
            totalDiscount,
            itemCount
        })

    } catch (error) {
        console.error('Checkout page loading error:', error)
        return res.status(500).render('500')
    }
}





const selectCheckoutAddress = async (req, res) => {
    try {
        const userId = req.session.user.id
        const addressId = req.params.id

        // Verify that this address belongs to the logged-in user
        const address = await Address.findOne({
            _id: addressId,
            user: userId
        })

        if (!address) {
            return res.status(404).json({
                success: false,
                message: 'Address not found'
            })
        }

        req.session.selectedCheckoutAddress = address._id.toString()

        return res.status(200).json({
            success: true
        })

    } catch (error) {
        console.error('Checkout address selection error:', error)

        return res.status(500).json({
            success: false,
            message: 'Something went wrong'
        })
    }
}


module.exports = {
    loadCheckout,
    selectCheckoutAddress
}