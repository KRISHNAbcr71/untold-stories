const express = require('express')
const router = express.Router()
const adminController = require('../controllers/admin/adminController')
const customerController = require('../controllers/admin/customerController')
const categoryController = require('../controllers/admin/categoryController')
const productController = require('../controllers/admin/productController')
const orderController = require('../controllers/admin/orderController')
const categoryOfferController = require('../controllers/admin/categoryOfferController')
const productOfferController = require('../controllers/admin/productOfferController')
const upload = require('../middlewares/multer')
const productUploadError = require('../middlewares/productUploadError')
const {isAdmin} = require('../middlewares/auth')

router.get('/login',adminController.loadLogin)
router.post('/login',adminController.login)

router.use(isAdmin)

router.get('/dashboard',adminController.loadDashboard)

router.get('/users',customerController.loadCustomers)
router.patch('/users/:id/blockUser',customerController.blockUser) // will do block and unblock user

router.get('/categories',categoryController.loadCategories)
router.post('/categories/addCategory',categoryController.addCategory)
router.patch('/categories/:id',categoryController.updateCategory)
router.patch('/categories/:id/listing-status',categoryController.updateCategoryListingStatus) // will do list and unlist categories
router.patch('/categories/:id/delete',categoryController.deleteCategory)

router.get('/products',productController.loadProducts)
router.post(
    '/addProduct',
    upload.array('productImages',10),
    productUploadError,
    productController.addProduct
)
router.patch(
    '/products/:id',
    upload.array('productImages',10),
    productUploadError,
    productController.updateProduct
)
router.patch('/products/:id/listing-status',productController.updateProductListingStatus)
router.patch('/products/:id/delete',productController.deleteProduct)

router.get('/orders',orderController.loadOrders)
router.patch('/orders/:orderId/status', orderController.updateOrderStatus)
router.get('/orders/:orderId/return-requests',orderController.getReturnRequests)
router.patch('/orders/:orderId/items/:orderItemId/return-review',orderController.reviewItemReturn)
router.patch('/orders/:orderId/return-review',orderController.reviewOrderReturn)

router.get('/category-offers',categoryOfferController.loadCategoryOffers);
router.post('/category-offers', categoryOfferController.createCategoryOffer);
router.patch('/category-offers/:id', categoryOfferController.updateCategoryOffer);
router.delete('/category-offers/:id', categoryOfferController.deleteCategoryOffer);

router.get('/product-offers', productOfferController.loadProductOffers)
router.post('/product-offers', productOfferController.createProductOffer);
router.patch('/product-offers/:id', productOfferController.updateProductOffer);
router.delete('/product-offers/:id', productOfferController.deleteProductOffer);


module.exports = router