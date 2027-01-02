const Product = require('../../models/Product');
const Category = require('../../models/Category');
const CategoryOffer = require('../../models/CategoryOffer')
const ProductOffer = require('../../models/ProductOffer')
const mongoose = require('mongoose')


const loadShop = async (req, res) => {
    try {
        const search = req.query.search || '';
        const sort = req.query.sort || '';
        const selectedCategory = (req.query.category || '').trim();
        const selectedAuthor = req.query.author || '';
        const selectedPriceRange = req.query.priceRange || '';

        const requestedPage = parseInt(req.query.page) || 1;
        const page = Math.max(requestedPage, 1);
        const limit = 6;
        const skip = (page - 1) * limit;

        const searchFilter = {};
        const categoryFilter = {};
        const authorFilter = {};

        if (search) {
            searchFilter.productName = {
                $regex: search,
                $options: 'i'
            };
        }

        if (selectedCategory) {
            categoryFilter.category = new mongoose.Types.ObjectId(selectedCategory);
        }

        if (selectedAuthor) {
            authorFilter.author = selectedAuthor;
        }

        let sortOptions = { createdAt: -1 };

        if (sort === 'price-low') {
            sortOptions = { effectivePrice: 1 };
        } else if (sort === 'price-high') {
            sortOptions = { effectivePrice: -1 };
        } else if (sort === 'name-asc') {
            sortOptions = { productName: 1 };
        } else if (sort === 'name-desc') {
            sortOptions = { productName: -1 };
        }

        const categoryIds = await Category.find({
            isListed: true,
            isDeleted: false
        }).distinct('_id');

        const categories = await Category.find({
            isListed: true,
            isDeleted: false
        }).sort({ createdAt: -1 });

        const currentDate = new Date();

        // Initial product filters
        const productPipeline = [
            {
                $match: {
                    isListed: true,
                    isDeleted: false,
                    category: { $in: categoryIds },
                    ...searchFilter,
                    ...categoryFilter,
                    ...authorFilter
                }
            },

            // Find applicable Category Offer
            {
                $lookup: {
                    from: 'categoryoffers',
                    let: { categoryId: '$category' },
                    pipeline: [
                        {
                            $match: {
                                $expr: {
                                    $and: [
                                        { $eq: ['$category', '$$categoryId'] },
                                        { $eq: ['$isActive', true] },
                                        { $eq: ['$isDeleted', false] },
                                        { $lte: ['$startDate', currentDate] },
                                        { $gte: ['$endDate', currentDate] }
                                    ]
                                }
                            }
                        },
                        {
                            $project: {
                                discountPercentage: 1
                            }
                        },
                        { $limit: 1 }
                    ],
                    as: 'categoryOffers'
                }
            },
            {
                $addFields: {
                    categoryOffer: {
                        $arrayElemAt: ['$categoryOffers', 0]
                    }
                }
            },

            // Find applicable Product Offer
            {
                $lookup: {
                    from: 'productoffers',
                    let: { productId: '$_id' },
                    pipeline: [
                        {
                            $match: {
                                $expr: {
                                    $and: [
                                        { $eq: ['$product', '$$productId'] },
                                        { $eq: ['$isActive', true] },
                                        { $eq: ['$isDeleted', false] },
                                        { $lte: ['$startDate', currentDate] },
                                        { $gte: ['$endDate', currentDate] }
                                    ]
                                }
                            }
                        },
                        {
                            $project: {
                                discountPercentage: 1
                            }
                        },
                        { $limit: 1 }
                    ],
                    as: 'productOffers'
                }
            },
            {
                $addFields: {
                    productOffer: {
                        $arrayElemAt: ['$productOffers', 0]
                    }
                }
            },

            // Choose the higher discount without stacking
            {
                $addFields: {
                    discountPercentage: {
                        $max: [
                            { $ifNull: ['$categoryOffer.discountPercentage', 0] },
                            { $ifNull: ['$productOffer.discountPercentage', 0] }
                        ]
                    }
                }
            },
            {
                $addFields: {
                    effectivePrice: {
                        $round: [
                            {
                                $multiply: [
                                    '$price',
                                    {
                                        $subtract: [
                                            1,
                                            { $divide: ['$discountPercentage', 100] }
                                        ]
                                    }
                                ]
                            },
                            2
                        ]
                    }
                }
            },
            {
                $addFields: {
                    discountedPrice: {
                        $cond: [
                            { $gt: ['$discountPercentage', 0] },
                            '$effectivePrice',
                            '$$REMOVE'
                        ]
                    }
                }
            }
        ];

        // Apply price filter using the effective selling price
        if (selectedPriceRange === '100-500') {
            productPipeline.push({
                $match: {
                    effectivePrice: {
                        $gte: 100,
                        $lte: 500
                    }
                }
            });
        } else if (selectedPriceRange === '500-1000') {
            productPipeline.push({
                $match: {
                    effectivePrice: {
                        $gt: 500,
                        $lte: 1000
                    }
                }
            });
        } else if (selectedPriceRange === '1000-plus') {
            productPipeline.push({
                $match: {
                    effectivePrice: { $gt: 1000 }
                }
            });
        }

        // Count products after applying all filters
        const countResult = await Product.aggregate([
            ...productPipeline,
            { $count: 'total' }
        ]);

        const totalProducts = countResult.length > 0
            ? countResult[0].total
            : 0;

        // Fetch products with sorting and pagination
        const products = await Product.aggregate([
            ...productPipeline,

            { $sort: sortOptions },
            { $skip: skip },
            { $limit: limit },

            // Get category details for the shop page
            {
                $lookup: {
                    from: 'categories',
                    localField: 'category',
                    foreignField: '_id',
                    as: 'categoryDetails'
                }
            },
            {
                $unwind: '$categoryDetails'
            },
            {
                $addFields: {
                    category: '$categoryDetails'
                }
            },
            {
                $project: {
                    categoryDetails: 0,
                    categoryOffer: 0,
                    productOffer: 0,
                    categoryOffers: 0,
                    productOffers: 0
                }
            }
        ]);

        const authors = await Product.distinct('author', {
            isListed: true,
            isDeleted: false,
            category: { $in: categoryIds }
        });

        authors.sort();

        const totalPages = Math.ceil(totalProducts / limit);

        if (totalPages > 0 && page > totalPages) {
            return res.redirect(`/shop?page=${totalPages}`);
        }

        return res.render('shop', {
            products,
            currentPage: page,
            totalPages,
            totalProducts,
            search,
            sort,
            categories,
            authors,
            selectedCategory,
            selectedAuthor,
            selectedPriceRange
        });

    } catch (error) {
        console.error('Error loading shop page:', error);
        return res.status(500).render('500');
    }
};



const loadProductDetails = async (req, res) => {
    try {
        const productId = req.params.id;

        if (!mongoose.Types.ObjectId.isValid(productId)) {
            return res.redirect('/shop');
        }

        const product = await Product.findOne({
            _id: productId,
            isListed: true,
            isDeleted: false
        }).populate({
            path: 'category',
            match: {
                isListed: true,
                isDeleted: false
            },
            select: 'name'
        });

        if (!product || !product.category) {
            return res.redirect('/shop');
        }

        // Find the currently applicable category offer
        const currentDate = new Date();

        const categoryOffer = await CategoryOffer.findOne({
            category: product.category._id,
            isActive: true,
            isDeleted: false,
            startDate: { $lte: currentDate },
            endDate: { $gte: currentDate }
        });

        // Find the currently applicable product offer
        const productOffer = await ProductOffer.findOne({
            product: product._id,
            isActive: true,
            isDeleted: false,
            startDate: { $lte: currentDate },
            endDate: { $gte: currentDate }
        });

        // Compare both offers and select the higher discount
        const categoryDiscount = categoryOffer
            ? categoryOffer.discountPercentage
            : 0;

        const productDiscount = productOffer
            ? productOffer.discountPercentage
            : 0;

        const highestDiscount = Math.max(
            categoryDiscount,
            productDiscount
        );

        // Calculate the discounted price
        if (highestDiscount > 0) {
            product.discountPercentage = highestDiscount;

            product.discountedPrice = Number(
                (
                    product.price -
                    (product.price * highestDiscount / 100)
                ).toFixed(2)
            );
        }

        const relatedProducts = await Product.find({
            _id: { $ne: product._id },
            category: product.category._id,
            isListed: true,
            isDeleted: false
        })
            .sort({ createdAt: -1 })
            .limit(4);

        return res.render('productDetails', {
            product,
            relatedProducts
        });

    } catch (error) {
        console.error('Error loading product details:', error);
        return res.status(500).render('500');
    }
};




module.exports = {
    loadShop,
    loadProductDetails
}