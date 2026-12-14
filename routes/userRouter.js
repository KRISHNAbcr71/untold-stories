const express = require('express')
const router = express.Router()
const userController = require('../controllers/user/userController')
const productController = require('../controllers/user/productController')
const cartController = require('../controllers/user/cartController')
const wishlistController = require('../controllers/user/wishlistController')
const profileController = require('../controllers/user/profileController')
const addressController = require('../controllers/user/addressController')
const checkoutController = require('../controllers/user/checkoutController')
const orderController = require('../controllers/user/orderController')
const paymentController = require('../controllers/user/paymentController')
const passport = require('../config/passport')
const {loginLimiter, otpLimiter, forgotPasswordLimiter, resendOtpLimiter} = require('../middlewares/rateLimiter')
const {isAuthenticated} = require('../middlewares/auth')
const upload = require('../middlewares/multer')

router.get('/',userController.loadHome)
router.get('/signup',userController.loadSignup)
router.post('/signup',userController.signup)
router.get('/verify-otp',userController.loadVerifyOtp)
router.post('/verify-otp',otpLimiter,userController.verifyOtp)
router.post('/resend-otp',resendOtpLimiter,userController.resendOtp)
router.get(
    '/auth/google',
    passport.authenticate('google',{
        scope:['profile','email'],
        session:false,
        prompt:'select_account'
    })
)
router.get(
    '/auth/google/callback',
    userController.googleAuthCallback
);

router.get('/login',userController.loadLogin)
router.post('/login',loginLimiter,userController.login)

router.get('/forgot-password',userController.loadForgotPassword)
router.post('/forgot-password',forgotPasswordLimiter,userController.forgotPassword)
router.get('/verify-forgot-password-otp',userController.loadVerifyForgotPasswordOtp)
router.post('/verify-forgot-password-otp',otpLimiter,userController.verifyForgotPasswordOtp)
router.post('/resend-forgot-password-otp',resendOtpLimiter,userController.resendForgotPasswordOtp)
router.get('/reset-password',userController.loadResetPassword)
router.post('/reset-password',userController.resetPassword)
router.post('/logout',userController.logout)

router.get('/shop',productController.loadShop)
router.get('/product/:id',productController.loadProductDetails)

router.get('/cart',isAuthenticated,cartController.loadCart)
router.post('/cart/add/:id',isAuthenticated,cartController.addToCart)
router.delete('/cart/remove/:id',isAuthenticated,cartController.removeFromCart)
router.patch('/cart/update/:id',isAuthenticated,cartController.updateCartQuantity)

router.get('/wishlist',isAuthenticated,wishlistController.loadWishlist)
router.post('/wishlist/add/:id',isAuthenticated,wishlistController.addToWishlist)
router.delete('/wishlist/remove/:id',isAuthenticated,wishlistController.removeFromWishlist)

router.get('/profile',isAuthenticated,profileController.loadProfile)
router.get('/profile/editName',isAuthenticated,profileController.loadEditName)
router.patch('/profile/editName',isAuthenticated,profileController.updateName)
router.get('/profile/editEmail',isAuthenticated,profileController.loadEditEmail)
router.patch('/profile/validateEmail',isAuthenticated,profileController.validateNewEmail)
router.get('/profile/verifyEmailOtp',isAuthenticated,profileController.loadVerifyEmailOtp)
router.post('/profile/verifyEmailOtp',isAuthenticated,profileController.verifyEmailOtp)
router.post('/profile/resendEmailOtp',isAuthenticated,profileController.resendEmailOtp)
router.get('/profile/editPassword',isAuthenticated,profileController.loadEditPassword)
router.patch('/profile/editPassword',isAuthenticated,profileController.updatePassword)
router.patch('/profile/editImage',isAuthenticated,upload.single('profileImage'),profileController.updateProfileImage)

router.get('/address',isAuthenticated,addressController.loadAddress)
router.get('/address/addAddress',isAuthenticated,addressController.loadAddAddress)
router.post('/address/addAddress',isAuthenticated,addressController.saveAddress)
router.patch('/address/select/:id',isAuthenticated,addressController.selectAddress)
router.get('/address/edit/:id', isAuthenticated, addressController.loadEditAddress)
router.patch('/address/edit/:id',isAuthenticated,addressController.editAddress)
router.delete('/address/delete/:id',isAuthenticated,addressController.deleteAddress)

router.get('/checkout',isAuthenticated,checkoutController.loadCheckout)
router.patch('/checkout/selectAddress/:id',isAuthenticated,checkoutController.selectCheckoutAddress)

router.post('/checkout/placeOrder',isAuthenticated,orderController.placeOrder)
router.get('/orderSuccess/:id',isAuthenticated, orderController.loadOrderSuccess)
router.get('/orderFailure/:id', isAuthenticated, orderController.loadOrderFailure)
router.get('/orders',isAuthenticated,orderController.loadMyOrders)
router.get('/order/:orderId',isAuthenticated,orderController.loadOrderDetails)
router.patch('/order/:orderId/cancelOrder',isAuthenticated,orderController.cancelOrder)
router.patch('/order/:orderId/cancelItem/:orderItemId',isAuthenticated,orderController.cancelItem)
router.patch('/order/:orderId/return',isAuthenticated,orderController.requestOrderReturn)
router.patch('/order/:orderId/returnItem/:orderItemId',isAuthenticated,orderController.requestReturn)
router.get('/order/:orderId/invoice',isAuthenticated,orderController.downloadInvoice)

router.post('/checkout/createRazorpayOrder',isAuthenticated,paymentController.createRazorpayOrder)
router.post('/checkout/verifyRazorpayPayment',isAuthenticated,paymentController.verifyRazorpayPayment)
router.post('/checkout/handleRazorpayPaymentFailure',isAuthenticated,paymentController.handleRazorpayPaymentFailure)
router.post('/checkout/retryRazorpayPayment', isAuthenticated, paymentController.retryRazorpayPayment)

module.exports = router

